import { randomBytes,hash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type postgres from 'postgres'
import { commitment,verifyGet,paymentOption,type Quote,type Headers } from '@tollguard-stacks/protocol'
import { inspectOrigin,preflight,vault,SponsorError,type Chain,type Issuer } from '@tollguard/sponsorship'

export type Admission = {chain:Chain,key:Buffer,issuer?:Issuer}

async function authenticatePayment(tx:postgres.TransactionSql,payId:string,url:string,proof:Headers,resourceHash?:string,mode:string="standard") {
  const [offer]=await tx`SELECT terms,commitment,public_origin,issuer_signature FROM offers
    JOIN resource_policies USING(operator_id,merchant_id,resource,version) WHERE pay_id=${payId}`
  if (!offer) throw new SponsorError('NOT_FOUND')
  const q:Quote=offer.terms
  if ((resourceHash!==undefined && resourceHash!==q.resourceHash) || q.mode!==mode || commitment(q)!==offer.commitment ||
      proof['tollguard-payer']!==q.payer || proof['tollguard-merchant']!==q.merchantId ||
      proof['tollguard-purchase-id']!==q.purchaseId || typeof url!=='string' ||
      hash('sha256','GET\n'+url)!==q.requestHash || new URL(url).origin!==offer.public_origin)
    throw new SponsorError('BINDING_MISMATCH')
  try {
    await verifyGet(url,'pay',proof,q.deliveryHash,async (_,n,expiry)=>{
      const claim=await tx`INSERT INTO status_nonces VALUES (${payId},${n},${expiry}) ON CONFLICT DO NOTHING`
      return claim.count===1
    })
  } catch { throw new SponsorError('INVALID_PROOF') }
  // Commit the HTTP nonce independently, even when the payment is later refused.
  return {q,signature:offer.issuer_signature??undefined}
}

async function available(tx:postgres.TransactionSql,q:Quote) {
  const payId=q.payId
  const [offer]=await tx`SELECT commitment FROM offers WHERE pay_id=${payId}`
  if (!offer || offer.commitment!==commitment(q)) throw new SponsorError('BINDING_MISMATCH')
  const [route]=await tx`SELECT max_fee,delegation_id FROM sponsor_routes WHERE sponsor=${q.sponsor} AND mode=${q.sponsorship}`
  if (!route) throw new SponsorError('SPONSOR_POLICY')
  const [existing]=await tx`SELECT state FROM sponsor_attempts WHERE pay_id=${payId}`
  if (existing) {
    const [used]=await tx`SELECT pay_id FROM deliveries WHERE pay_id=${payId}`
    throw new SponsorError(used?'PAYMENT_REPLAY':'PAYMENT_IN_PROGRESS')
  }
  if (Date.now()>=q.expires*1000) throw new SponsorError('QUOTE_EXPIRED')
  return route
}

export async function admit(
  scoped:<T>(run:(tx:postgres.TransactionSql)=>Promise<T>)=>Promise<T>,
  config:Admission,payId:string,url:string,proof:Headers,resourceHash?:string,mode='standard'
) {
  const {q,signature}=await scoped(tx=>authenticatePayment(tx,payId,url,proof,resourceHash,mode))
  const route=await scoped(tx=>available(tx,q))
  let origin:string,nonce:bigint
  try {
    const encoded=proof['payment-signature']
    const raw=Buffer.from(encoded,'base64')
    const msg=JSON.parse(raw.toString())
    if (raw.toString('base64')!==encoded || msg.x402Version!==2 || msg.payload.payId!==payId ||
        !isDeepStrictEqual(msg.accepted,paymentOption(q,signature))) throw Error('INVALID_PAYMENT')
    const bytes=Buffer.from(msg.payload.transaction,'base64')
    if (bytes.toString('base64')!==msg.payload.transaction) throw Error('INVALID_BYTES')
    origin=bytes.toString('hex')
    nonce=(await inspectOrigin(q,origin)).nonce
  } catch { throw new SponsorError('INVALID_PROOF') }
  // No SQL connection or advisory lock while waiting on external providers.
  const [fee,wallet]=await Promise.all([
    preflight(config.chain,q,origin,nonce),config.chain.sponsor(q.sponsor)
  ])
  if (fee>BigInt(route.max_fee)) throw new SponsorError('SPONSOR_POLICY')
  if (typeof wallet.available!=='bigint' || wallet.available<0n ||
      typeof wallet.nonce!=='bigint' || wallet.nonce<0n) throw new SponsorError('DEPENDENCY_UNAVAILABLE')
  if (wallet.available<fee) throw new SponsorError('SPONSOR_INSUFFICIENT_STX')
  if (wallet.busy) throw new SponsorError('SPONSOR_NONCE_CONFLICT')
  return scoped(async tx=>{
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${payId},1))`
    const current=await available(tx,q)
    if (current.delegation_id!==route.delegation_id || fee>BigInt(current.max_fee))
      throw new SponsorError('SPONSOR_POLICY')
    const id=randomBytes(32).toString('hex')
    const box=vault(config.key).seal(id+':origin',origin)
    try {
      await tx`INSERT INTO sponsor_attempts(attempt_id,pay_id,fee,origin_box,payer_nonce)
        VALUES (${id},${payId},${String(fee)},${box},${String(nonce)})`
    } catch (error) {
      if (error instanceof Error && ['SPONSOR_POLICY','SPONSOR_BUDGET_EXCEEDED','QUOTE_EXPIRED'].includes(error.message))
        throw new SponsorError(error.message)
      const pg=error as {code?:string,constraint_name?:string}
      if (pg.code==='23505') throw new SponsorError(pg.constraint_name==='sponsor_busy' ? 'SPONSOR_BUSY' :
        pg.constraint_name==='payer_nonce_once' ? 'PAYER_NONCE_CONFLICT' : 'PAYMENT_IN_PROGRESS')
      throw error
    }
    return {payId,quote:'admitted',settlement:'pending',delivery:'ungranted'}
  })
}
