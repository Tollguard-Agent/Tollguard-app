import { setTimeout as sleep } from 'node:timers/promises'
import { projection,reserve,finish,acquire } from './delivery.js'
import { admit,type Admission } from './admission.js'
import { hash, randomBytes } from 'node:crypto'
import postgres from 'postgres'
import { commitment, verifyGet, type Headers, type Quote } from '@tollguard/protocol'

export type Scope = { credential: string, operatorId: string, merchantId: string }
export type Purchase = {
  purchaseId: string
  resource: string
  requestHash: string
  payer: string
  deliveryHash: string
}
type Row = { terms: Quote, commitment: string, resource: string }
const id = /^[0-9a-f]{64}$/
export class StoreError extends Error {}

export function localDatabase(password: string, max = 4) {
  return postgres({host:'127.0.0.1', port:55432, database:'tollguard_test', user:'tollguard_app',
    password, max, ssl:false, connect_timeout:5, idle_timeout:10, onnotice:()=>{}})
}

export function repository(db: postgres.Sql, admission?: Admission) {
  function scoped<T>(scope: Scope, issue: boolean, run: (tx: postgres.TransactionSql) => Promise<T>) {
    if (![scope.operatorId, scope.merchantId, scope.credential].every(v => typeof v === 'string' && id.test(v)))
      throw new StoreError('NOT_FOUND')
    return db.begin(async tx => {
      await tx`SELECT set_config('tg.operator', ${scope.operatorId}, true),
        set_config('tg.merchant', ${scope.merchantId}, true),
        set_config('tg.credential', ${hash('sha256',scope.credential)}, true)`
      const [grant] = await tx`SELECT can_read, can_issue FROM access_grants`
      if (!grant?.can_read || (issue && !grant.can_issue)) throw new StoreError('NOT_FOUND')
      return run(tx)
    })
  }

  return {
    reserve(scope:Scope,id:string,url:string,proof:Headers,resourceHash?:string) {
      return scoped(scope,true,tx=>reserve(tx,id,url,proof,resourceHash))
    },
    finish(scope:Scope,id:string,token:string,outcome:string) {
      return scoped(scope,true,tx=>finish(tx,id,token,outcome))
    },
    async admit(scope:Scope,payId:string,url:string,proof:Headers,resourceHash?:string,waitMs=0) {
      if (!admission) throw new StoreError('SPONSOR_UNAVAILABLE')
      if (!Number.isInteger(waitMs) || waitMs<0 || waitMs>8000) throw new StoreError('INVALID_REQUEST')
      const pending=await scoped(scope,true,tx=>admit(tx,admission,payId,url,proof,resourceHash))
      // Commit admission before polling so the signing and observation workers can run.
      const until=Date.now()+waitMs
      while (Date.now()<until) {
        const grant=await scoped(scope,true,async tx=>{
          const view=await projection(tx,payId)
          if (!view) return
          if (view.delivery!=='ungranted') throw new StoreError('PAYMENT_REPLAY')
          if (!view.canResume) return
          const [row]=await tx`SELECT terms FROM offers WHERE pay_id=${payId}`
          const q:Quote=row.terms
          return acquire(tx,payId,q.depth,q.amount,q.payer)
        })
        if (grant?.token) return grant
        if (grant?.error==='PAYMENT_REPLAY') throw new StoreError(grant.error)
        await sleep(Math.min(150,until-Date.now()))
      }
      return pending
    },
    issue(scope: Scope, input: Purchase, buyer?:{url:string,proof:Headers}) {
      if (![input.purchaseId,input.deliveryHash,input.requestHash].every(v => typeof v === 'string' && id.test(v))
          || typeof input.resource !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(input.resource)
          || typeof input.payer !== 'string' || !/^S[TN][A-Z0-9]{20,40}$/.test(input.payer))
        throw new StoreError('INVALID_REQUEST')
      return scoped(scope, true, async tx => {
        const {operatorId, merchantId} = scope
        const {purchaseId, payer, requestHash, deliveryHash, resource} = input
        async function authorize(q:Quote) {
          if (!buyer) return
          const {url,proof}=buyer
          try {
            if (proof['tollguard-merchant']!==merchantId || proof['tollguard-purchase-id']!==purchaseId ||
                proof['tollguard-payer']!==payer || hash('sha256','GET\n'+url)!==requestHash) throw Error()
            await verifyGet(url,'quote',proof,deliveryHash,async (_,nonce,expiry)=>{
              const claim=await tx`INSERT INTO status_nonces VALUES (${q.payId},${nonce},${expiry})
                ON CONFLICT DO NOTHING`
              return claim.count===1
            })
          } catch { throw new StoreError('INVALID_PROOF') }
        }
        // Select the original offer before resolving any newer policy.
        await tx`SELECT pg_advisory_xact_lock(hashtextextended(${operatorId + merchantId + purchaseId},0))`
        const [existing] = await tx<Row[]>`SELECT terms, commitment, resource FROM offers WHERE purchase_id=${purchaseId}`
        if (existing) {
          const q = existing.terms
          if (existing.resource !== resource || q.payer !== payer || q.deliveryHash !== deliveryHash ||
              q.requestHash !== requestHash) throw new StoreError('PURCHASE_CONFLICT')
          if (commitment(q) !== existing.commitment) throw Error('INCONSISTENT_OFFER')
          await authorize(q)
          return {terms:q, commitment:existing.commitment}
        }
        const [policy] = await tx`SELECT *, floor(extract(epoch FROM statement_timestamp()))::int AS issued
          FROM resource_policies WHERE resource=${resource} AND active AND request_hash=${requestHash}`
        if (!policy) throw new StoreError('NOT_FOUND')
        const terms: Quote = {
          operatorId, merchantId, purchaseId, payId:randomBytes(32).toString('hex'),
          requestHash, deliveryHash, payer, resourceHash:hash('sha256',resource + ':' + policy.version),
          subjectHash:null, payee:policy.payee, amount:String(policy.amount), depth:policy.depth,
          sponsorship:policy.sponsorship, sponsor:policy.sponsor, issued:policy.issued,
          expires:policy.issued + 120, mode:'standard', settlement:null,
        }
        let digest: string
        try { digest = commitment(terms) } catch { throw new StoreError('INVALID_REQUEST') }
        await tx`INSERT INTO offers(operator_id,merchant_id,purchase_id,pay_id,resource,version,terms,commitment)
          VALUES (${operatorId},${merchantId},${purchaseId},${terms.payId},${resource},${policy.version},
            ${tx.json(terms)},${digest})`
        await authorize(terms)
        return {terms, commitment:digest}
      })
    },
    claimEvent(scope: Scope) {
      return scoped(scope, true, async tx => {
        const [row] = await tx`
          WITH candidate AS (
            SELECT pay_id FROM offer_events
            WHERE completed_at IS NULL AND (lease_until IS NULL OR lease_until <= clock_timestamp())
            ORDER BY pay_id LIMIT 1 FOR UPDATE SKIP LOCKED
          )
          UPDATE offer_events e SET generation = generation + 1, lease_until = clock_timestamp() + interval '30 seconds'
          FROM candidate c WHERE e.pay_id = c.pay_id
          RETURNING e.pay_id, e.generation`
        return row ? {payId:String(row.pay_id),generation:Number(row.generation)} : null
      })
    },
    completeEvent(scope: Scope, claim: {payId:string, generation:number}) {
      return scoped(scope, true, async tx => {
        const result = await tx`
          UPDATE offer_events SET completed_at=clock_timestamp()
          WHERE pay_id=${claim.payId} AND generation=${claim.generation}
            AND completed_at IS NULL AND lease_until > clock_timestamp()`
        return result.count === 1
      })
    },
    status(scope: Scope, payId: string, buyer?: Headers) {
      return scoped(scope, false, async tx => {
        const [row] = await tx`SELECT terms, public_origin,
          (terms->>'expires')::bigint <= extract(epoch FROM statement_timestamp()) AS expired
          FROM offers JOIN resource_policies USING(operator_id,merchant_id,resource,version)
          WHERE pay_id=${payId}`
        if (!row) throw new StoreError('NOT_FOUND')
        if (buyer) {
          const q: Quote = row.terms
          if (!row.public_origin || buyer['tollguard-payer'] !== q.payer ||
              buyer['tollguard-merchant'] !== q.merchantId || buyer['tollguard-purchase-id'] !== q.purchaseId)
            throw new StoreError('NOT_FOUND')
          const target = row.public_origin + '/v1/payments/' + payId
          try {
            if (new URL(target).origin !== row.public_origin) throw Error('INVALID_ORIGIN')
            await verifyGet(target,'status',buyer,q.deliveryHash,async (_,nonce,expiry)=>{
              const claim = await tx`INSERT INTO status_nonces VALUES (${payId},${nonce},${expiry})
                ON CONFLICT DO NOTHING`
              return claim.count === 1
            })
          } catch { throw new StoreError('NOT_FOUND') }
        }
        const [attempt]=await tx`SELECT state,tx_id,error FROM sponsor_attempts WHERE pay_id=${payId}`
        const settlement = !attempt ? 'not_started' : attempt.state==='denied' ? 'failed' :
          ['submitted','spent'].includes(attempt.state) ? 'submitted' :
          ['review','broadcasting'].includes(attempt.state) ? 'reconciling' : 'pending'
        const view=attempt?.tx_id && await projection(tx,payId)
        if (view) {
          const {observed,...details}=view
          return {payId,mode:row.terms.mode,payee:row.terms.payee,network:'stacks:2147483648',
            quote:'admitted',txId:attempt.tx_id,confirmations:{observed,required:row.terms.depth},...details}
        }
        return {payId, mode:row.terms.mode, network:'stacks:2147483648',
          quote:attempt ? 'admitted' : row.expired ? 'expired' : 'issued', settlement, delivery:'ungranted',
          txId:attempt?.tx_id ?? undefined, error:attempt?.error ?? undefined,
          confirmations:{observed:0,required:row.terms.depth}, canResume:false}
      })
    },
  }
}
export { queue, workerDatabase } from './queue.js'
export * from './observation.js'
