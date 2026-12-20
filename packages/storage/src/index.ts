import { setTimeout as sleep } from 'node:timers/promises'
import { strictHeight,type StrictTerms } from '@tollguard/sponsorship'
import { projection,reserve,finish,acquire } from './delivery.js'
import { admit,type Admission } from './admission.js'
import { isDeepStrictEqual } from 'node:util'
import { hash, randomBytes } from 'node:crypto'
import type postgres from 'postgres'
import { database } from './config.js'
import { commitment, paymentOption, verifyGet, type Headers, type Quote } from '@tollguard-stacks/protocol'

export type Scope = { credential: string, operatorId: string, merchantId: string }
export type Purchase = {
  purchaseId: string
  resource: string
  requestHash: string
  payer: string
  deliveryHash: string
}
type Row = { issuer_signature:string|null, terms: Quote, commitment: string, resource: string }
const id = /^[0-9a-f]{64}$/
export class StoreError extends Error {}

export function localDatabase(password: string, max = 4) {
  return database('app',password,max)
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
    reserve(scope:Scope,id:string,url:string,proof:Headers,resourceHash?:string,mode='standard') {
      return scoped(scope,true,tx=>reserve(tx,id,url,proof,resourceHash,mode))
    },
    finish(scope:Scope,id:string,token:string,outcome:string) {
      return scoped(scope,true,tx=>finish(tx,id,token,outcome))
    },
    async admit(scope:Scope,payId:string,url:string,proof:Headers,resourceHash?:string,waitMs=0,mode='standard') {
      if (!admission) throw new StoreError('SPONSOR_UNAVAILABLE')
      if (!Number.isInteger(waitMs) || waitMs<0 || waitMs>8000) throw new StoreError('INVALID_REQUEST')
      async function transaction<T>(run:(tx:postgres.TransactionSql)=>Promise<T>) {
        const result=await scoped(scope,true,async tx=>({value:await run(tx)}))
        return result.value
      }
      const pending=await admit(transaction,admission,payId,url,proof,resourceHash,mode)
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
    async issue(scope: Scope, input: Purchase, buyer?:{url:string,proof:Headers,mode?:string}) {
      if (![input.purchaseId,input.deliveryHash,input.requestHash].every(v => typeof v === 'string' && id.test(v))
          || typeof input.resource !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(input.resource)
          || typeof input.payer !== 'string' || !/^S[TN][A-Z0-9]{20,40}$/.test(input.payer))
        throw new StoreError('INVALID_REQUEST')
      const {operatorId,merchantId}=scope
      const {purchaseId,payer,requestHash,deliveryHash,resource}=input
      const mode=buyer?.mode??'standard'
      async function existing(tx:postgres.TransactionSql) {
        const [retired]=await tx`SELECT 1 FROM retired_purchases WHERE purchase_id=${purchaseId}`
        if (retired) throw new StoreError('PURCHASE_CONFLICT')
        const [row]=await tx<Row[]>`SELECT terms,commitment,resource,issuer_signature FROM offers WHERE purchase_id=${purchaseId}`
        if (!row) return
        const q=row.terms
        if (row.resource!==resource || q.payer!==payer || q.deliveryHash!==deliveryHash ||
            q.requestHash!==requestHash) throw new StoreError('PURCHASE_CONFLICT')
        if (commitment(q)!==row.commitment) throw Error('INCONSISTENT_OFFER')
        if (mode!==q.mode) throw new StoreError('POLICY_MISMATCH')
        return {terms:q,commitment:row.commitment,signature:row.issuer_signature??undefined}
      }
      async function active(tx:postgres.TransactionSql) {
        const [row]=await tx`SELECT * FROM resource_policies WHERE resource=${resource} AND active AND request_hash=${requestHash}`
        if (!row) throw new StoreError('NOT_FOUND')
        if (mode!==(row.strict_deployment===null?'standard':'strict')) throw new StoreError('POLICY_MISMATCH')
        if (buyer && new URL(buyer.url).origin!==row.public_origin) throw new StoreError('INVALID_PROOF')
        return row
      }
      if (buyer) {
        await scoped(scope,true,async tx=>{
          const {url,proof}=buyer
          try {
            if (proof['tollguard-merchant']!==merchantId || proof['tollguard-purchase-id']!==purchaseId ||
                proof['tollguard-payer']!==payer || hash('sha256','GET\n'+url)!==requestHash) throw Error()
            await verifyGet(url,'quote',proof,deliveryHash,async (_,nonce,expiry)=>{
              const claim=await tx`INSERT INTO quote_nonces VALUES
                (${operatorId},${merchantId},${purchaseId},${nonce},${expiry}) ON CONFLICT DO NOTHING`
              return claim.count===1
            })
          } catch { throw new StoreError('INVALID_PROOF') }
        })
      }
      const snapshot=await scoped(scope,true,async tx=>{
        const found=await existing(tx)
        if (found) return {found}
        const policy=await active(tx)
        const [clock]=await tx`SELECT floor(extract(epoch FROM statement_timestamp()))::int AS issued`
        return {policy,issued:clock.issued}
      })
      if (snapshot.found) return snapshot.found
      const {policy,issued}=snapshot
      const identity = {operatorId,merchantId,payer,payId:randomBytes(32).toString('hex')}
      let profile:Pick<StrictTerms,'mode'|'settlement'>|{mode:'standard',settlement:null}=
        {mode:'standard',settlement:null}
      if (policy.strict_deployment!==null) {
        if (!admission?.issuer || buyer?.mode!=='strict') throw new StoreError('STRICT_UNAVAILABLE')
        try {
          const height=await strictHeight(admission.chain,identity,policy.strict_deployment)
          profile={mode:'strict',settlement:{...policy.strict_deployment,expiryHeight:height+24}}
        } catch { throw new StoreError('STRICT_UNAVAILABLE') }
      }
      const terms: Quote = {
        ...identity, purchaseId,
        requestHash, deliveryHash, resourceHash:hash('sha256',resource + ':' + policy.version),
        subjectHash:null, payee:policy.payee, amount:String(policy.amount), depth:policy.depth,
        sponsorship:policy.sponsorship, sponsor:policy.sponsor, issued,
        expires:issued + 120, ...profile,
      }
      let digest: string
      try { digest = commitment(terms) } catch { throw new StoreError('INVALID_REQUEST') }
      let signature:string|undefined
      if (terms.mode==='strict') {
        try {
          if (!admission?.issuer) throw Error('NO_ISSUER')
          signature=await admission.issuer.sign(terms)
          paymentOption(terms,signature)
        } catch { throw new StoreError('STRICT_UNAVAILABLE') }
      }
      return scoped(scope,true,async tx=>{
        // A concurrent issuer may already have committed the original purchase.
        await tx`SELECT pg_advisory_xact_lock(hashtextextended(${operatorId+merchantId+purchaseId},0))`
        const found=await existing(tx)
        if (found) return found
        if (!isDeepStrictEqual(policy,await active(tx))) throw new StoreError('POLICY_MISMATCH')
        if (Date.now()>=terms.expires*1000) throw new StoreError('QUOTE_EXPIRED')
        const [persisted]=await tx`INSERT INTO offers(operator_id,merchant_id,purchase_id,pay_id,resource,version,terms,commitment,issuer_signature)
          VALUES (${operatorId},${merchantId},${purchaseId},${terms.payId},${resource},${policy.version},
            ${tx.json(terms)},${digest},${signature??null}) RETURNING terms`
        return {terms:persisted.terms, commitment:digest,signature}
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
        const s=row.terms.settlement
        const strict=s?{settlementContract:s.contract,writerGeneration:String(s.generation),
          guard:s.guard,expiryHeight:s.expiryHeight,issuerKeyId:s.issuerKeyId,version:s.version}:{}
        const settlement = !attempt ? 'not_started' : attempt.state==='denied' ? 'failed' :
          ['submitted','spent'].includes(attempt.state) ? 'submitted' :
          ['review','broadcasting'].includes(attempt.state) ? 'reconciling' : 'pending'
        const view=attempt?.tx_id && await projection(tx,payId)
        if (view) {
          const {observed,...details}=view
          return {...strict,payId,mode:row.terms.mode,payee:row.terms.payee,network:'stacks:2147483648',
            quote:'admitted',txId:attempt.tx_id,confirmations:{observed,required:row.terms.depth},...details}
        }
        return {...strict,payId, mode:row.terms.mode, network:'stacks:2147483648',
          quote:attempt ? 'admitted' : row.expired ? 'expired' : 'issued', settlement, delivery:'ungranted',
          txId:attempt?.tx_id ?? undefined, error:attempt?.error ?? undefined,
          confirmations:{observed:0,required:row.terms.depth}, canResume:false}
      })
    },
  }
}
export { queue, workerDatabase } from './queue.js'
export * from './observation.js'
export {serviceDatabase,sponsorshipKey,portNumber} from './config.js'
