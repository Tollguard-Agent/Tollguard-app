import { randomBytes,hash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type postgres from 'postgres'
import { commitment,verifyGet,paymentOption,type Quote,type Headers } from '@tollguard/protocol'
import { inspectOrigin,preflight,vault,SponsorError,type Chain,type Issuer } from '@tollguard/sponsorship'

export type Admission = {chain:Chain,key:Buffer,issuer?:Issuer}

export async function admit(tx:postgres.TransactionSql,config:Admission,payId:string,url:string,proof:Headers,resourceHash?:string,mode:string="standard") {
  const [offer]=await tx`SELECT terms,commitment,public_origin,issuer_signature FROM offers
    JOIN resource_policies USING(operator_id,merchant_id,resource,version) WHERE pay_id=${payId}`
  if (!offer) throw new SponsorError('NOT_FOUND')
  const q:Quote=offer.terms
  if ((resourceHash!==undefined && resourceHash!==q.resourceHash) || q.mode!==mode || commitment(q)!==offer.commitment ||
      proof['tollguard-payer']!==q.payer || proof['tollguard-merchant']!==q.merchantId ||
      proof['tollguard-purchase-id']!==q.purchaseId || typeof url!=='string' ||
      hash('sha256','GET\n'+url)!==q.requestHash || new URL(url).origin!==offer.public_origin)
    throw new SponsorError('BINDING_MISMATCH')
  const [route]=await tx`SELECT max_fee FROM sponsor_routes WHERE sponsor=${q.sponsor} AND mode=${q.sponsorship}`
  if (!route) throw new SponsorError('SPONSOR_POLICY')
  let origin:string,nonce:bigint
  try {
    await verifyGet(url,'pay',proof,q.deliveryHash,async (_,n,expiry)=>{
      const claim=await tx`INSERT INTO status_nonces VALUES (${payId},${n},${expiry}) ON CONFLICT DO NOTHING`
      return claim.count===1
    })
    const encoded=proof['payment-signature']
    const raw=Buffer.from(encoded,'base64')
    const msg=JSON.parse(raw.toString())
    if (raw.toString('base64')!==encoded || msg.x402Version!==2 || msg.payload.payId!==payId ||
        !isDeepStrictEqual(msg.accepted,paymentOption(q,offer.issuer_signature??undefined))) throw Error('INVALID_PAYMENT')
    const bytes=Buffer.from(msg.payload.transaction,'base64')
    if (bytes.toString('base64')!==msg.payload.transaction) throw Error('INVALID_BYTES')
    origin=bytes.toString('hex')
    nonce=(await inspectOrigin(q,origin)).nonce
  } catch { throw new SponsorError('INVALID_PROOF') }
  await tx`SELECT pg_advisory_xact_lock(hashtextextended(${payId},1))`
  const [existing]=await tx`SELECT state FROM sponsor_attempts WHERE pay_id=${payId}`
  if (existing) {
    const [used]=await tx`SELECT pay_id FROM deliveries WHERE pay_id=${payId}`
    throw new SponsorError(used?'PAYMENT_REPLAY':'PAYMENT_IN_PROGRESS')
  }
  if (Date.now()>=q.expires*1000) throw new SponsorError('QUOTE_EXPIRED')
  const fee=await preflight(config.chain,q,origin,nonce)
  if (fee>BigInt(route.max_fee)) throw new SponsorError('SPONSOR_POLICY')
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
}
