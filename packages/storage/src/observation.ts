import type postgres from 'postgres'
import type { PaymentTarget } from '@tollguard/sponsorship'

export type Block = {height:number,hash:string,index:string,parent:string,parentIndex:string}
export type Evidence = {
  settlement:'submitted'|'included'|'confirmed'|'reconciling'|'failed'
  observed:number
  cursor:Block[]
  reason?:string
  lost?:boolean
  ancestor?:number
}
export type Watch = PaymentTarget & {revision:string, previousCheck:Date|null, started:Date, cursor:Block[]}

export function observations(db:postgres.Sql) {
  return {
    async due() {
      return db`SELECT a.pay_id FROM sponsor_attempts a LEFT JOIN payment_views v USING(pay_id)
        WHERE a.tx_id IS NOT NULL AND a.state IN ('broadcasting','submitted','spent','review')
        AND (v.checked_at IS NULL OR v.checked_at < now()-interval '5 seconds')
        ORDER BY v.checked_at NULLS FIRST LIMIT 32`
    },
    async read(payId:string):Promise<Watch|undefined> {
      const [r]=await db`SELECT a.tx_id,a.fee,a.sponsor_nonce,a.payer_nonce,o.terms,o.commitment,
        v.revision,v.checked_at,v.cursor_data,clock_timestamp() AS started FROM sponsor_attempts a
        JOIN offers o USING(pay_id) LEFT JOIN payment_views v USING(pay_id)
        WHERE pay_id=${payId} AND a.tx_id IS NOT NULL AND a.sponsor_nonce IS NOT NULL
        AND a.state IN ('broadcasting','submitted','spent','review')`
      if (!r) return
      return {terms:r.terms,digest:r.commitment,txId:r.tx_id,fee:r.fee,payerNonce:r.payer_nonce,
        sponsorNonce:r.sponsor_nonce,revision:r.revision??'0',previousCheck:r.checked_at??null,started:r.started,cursor:r.cursor_data??[]}
    },
    async save(w:Watch,e:Evidence) {
      const id=w.terms.payId
      return db.begin(async tx=>{
        // No network I/O under the same lock used to authorize a delivery.
        await tx`SELECT pg_advisory_xact_lock(hashtextextended(${id},5))`
        const [current]=await tx`SELECT v.*,d.pay_id AS granted
          FROM sponsor_attempts a LEFT JOIN payment_views v USING(pay_id) LEFT JOIN deliveries d USING(pay_id)
          WHERE a.pay_id=${id} AND a.tx_id=${w.txId}`
        if (!current || (current.revision??'0')!==w.revision ||
            current.checked_at?.getTime()!==w.previousCheck?.getTime()) return false
        const incident=Boolean(current.incident || (current.granted && e.lost))
        const block=e.cursor[0]
        // Repeated polling of the same chain event only refreshes the evidence lease.
        if (current.settlement===e.settlement && current.incident===incident &&
            current.observed===e.observed && current.reason===(e.reason??null) &&
            current.cursor_data.at(-1)?.index===e.cursor.at(-1)?.index &&
            current.cursor_data[0]?.index===block?.index) {
          await tx`UPDATE payment_views SET checked_at=${w.started} WHERE pay_id=${id}`
          return true
        }
        const revision=String(BigInt(w.revision)+1n)
        const [saved]=await tx`INSERT INTO payment_views AS v
          (pay_id,tx_id,revision,settlement,observed,checked_at,block_height,block_hash,cursor_data,reason,incident)
          VALUES (${id},${w.txId},${revision},${e.settlement},${e.observed},${w.started},
            ${block?.height??null},${block?.hash??null},${tx.json(e.cursor)},${e.reason??null},${incident})
          ON CONFLICT(pay_id) DO UPDATE SET revision=excluded.revision, settlement=excluded.settlement,
            observed=excluded.observed,checked_at=excluded.checked_at,block_height=excluded.block_height,
            block_hash=excluded.block_hash,cursor_data=excluded.cursor_data,reason=excluded.reason,
            incident=excluded.incident RETURNING to_jsonb(v)-'cursor_data' AS snapshot`
        await tx`INSERT INTO payment_history VALUES (${id},${revision},
          ${tx.json({...saved.snapshot,tip:e.cursor.at(-1)?.index??null,ancestor:e.ancestor??null})})`
        return true
      })
    },
  }
}
