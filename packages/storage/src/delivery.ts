import { hash, randomBytes } from 'node:crypto'
import type postgres from 'postgres'
import { commitment, verifyGet, type Headers, type Quote } from '@tollguard-stacks/protocol'
import { StoreError } from './index.js'

export async function projection(tx:postgres.TransactionSql,id:string) {
  const [r]=await tx`SELECT v.*,
      v.checked_at BETWEEN clock_timestamp()-interval '30 seconds' AND clock_timestamp() AS fresh,
      v.checked_at+interval '30 seconds' AS valid_until,
      CASE WHEN d.outcome='reserved' AND d.reserved_at<=clock_timestamp()-interval '30 seconds'
        THEN 'uncertain' ELSE coalesce(d.outcome,'ungranted') END AS delivery
    FROM payment_views v LEFT JOIN deliveries d USING(pay_id)
    JOIN sponsor_attempts a ON a.pay_id=v.pay_id AND a.tx_id=v.tx_id WHERE v.pay_id=${id}`
  if (!r) return
  const settlement=r.fresh?r.settlement:'reconciling'
  return {settlement, delivery:r.delivery, incident:r.incident, observed:r.fresh?r.observed:0,
    checkedAt:r.checked_at,validUntil:r.valid_until,blockHeight:r.block_height,blockHash:r.block_hash,
    error:r.incident?'POST_DELIVERY_REORG':r.fresh?r.reason??undefined:'STALE_OBSERVATION',
    canResume:settlement==='confirmed' && !r.incident && r.delivery==='ungranted'}
}

export async function reserve(tx:postgres.TransactionSql,id:string,url:string,proof:Headers,resourceHash?:string,mode:string="standard") {
  const [row]=await tx`SELECT terms,commitment,public_origin FROM offers
    JOIN resource_policies USING(operator_id,merchant_id,resource,version) WHERE pay_id=${id}`
  if (!row) throw new StoreError('NOT_FOUND')
  const q:Quote=row.terms
  try {
    if ((resourceHash!==undefined && resourceHash!==q.resourceHash) || q.mode!==mode || commitment(q)!==row.commitment || typeof url!=='string' ||
        hash('sha256','GET\n'+url)!==q.requestHash || new URL(url).origin!==row.public_origin ||
        proof['tollguard-resume']!==id || proof['tollguard-purchase-id']!==q.purchaseId ||
        proof['tollguard-payer']!==q.payer || proof['tollguard-merchant']!==q.merchantId) throw Error()
    await verifyGet(url,'resume',proof,q.deliveryHash,async (_,nonce,expiry)=>{
      const claim=await tx`INSERT INTO status_nonces VALUES (${id},${nonce},${expiry}) ON CONFLICT DO NOTHING`
      return claim.count===1
    })
  } catch { throw new StoreError('INVALID_PROOF') }
  return acquire(tx,id,q.depth,q.amount,q.payer)
}

// Only reached after an authenticated admission or a fresh resume proof.
export async function acquire(tx:postgres.TransactionSql,id:string,depth:number,amount:string,payer:string) {
  await tx`SELECT pg_advisory_xact_lock(hashtextextended(${id},5))`
  const token=randomBytes(32).toString('hex')
  const [grant]=await tx`INSERT INTO deliveries(pay_id,tx_id,revision,token_hash)
    SELECT v.pay_id,v.tx_id,v.revision,${hash('sha256',token)} FROM payment_views v
    JOIN sponsor_attempts a USING(pay_id,tx_id)
    WHERE v.pay_id=${id} AND v.settlement='confirmed' AND NOT v.incident AND v.observed>=${depth}
      AND v.checked_at BETWEEN clock_timestamp()-interval '30 seconds' AND clock_timestamp()
    ON CONFLICT DO NOTHING RETURNING tx_id`
  if (!grant) {
    const [used]=await tx`SELECT pay_id FROM deliveries WHERE pay_id=${id}`
    // Commit the HTTP nonce even if the purchase isn't yet deliverable.
    return {error:used?'PAYMENT_REPLAY':'PAYMENT_NOT_READY'}
  }
  return {token,receipt:{success:true,transaction:grant.tx_id,network:'stacks:2147483648',payer,amount}}
}

export async function finish(tx:postgres.TransactionSql,id:string,token:string,outcome:string) {
  if (typeof token!=='string' || !/^[a-f0-9]{64}$/.test(token) || !['served','uncertain'].includes(outcome))
    throw new StoreError('INVALID_REQUEST')
  const result=await tx`UPDATE deliveries SET outcome=${outcome},finished_at=clock_timestamp()
    WHERE pay_id=${id} AND token_hash=${hash('sha256',token)} AND outcome='reserved'
    AND reserved_at>clock_timestamp()-interval '30 seconds'`
  if (!result.count) throw new StoreError('NOT_FOUND')
  return {delivery:outcome}
}
