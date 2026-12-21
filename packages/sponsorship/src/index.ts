import { createCipheriv, createDecipheriv, hash, randomBytes } from 'node:crypto'
import {
  AuthType, deserializeTransaction, isSingleSig, nextVerification,
} from '@stacks/transactions'
import { commitment, verifyPaymentBytes, type Quote } from '@tollguard-stacks/protocol'
import {issuerProof,strictHeight,type Deployment,type Intent} from './strict.js'
export * from './strict.js'
export * from './node.js'
export * from './remote.js'

export type Order = {
  id:string
  terms:Quote
  origin:string
  fee:string
}
export type Decision =
  | {state:'signed', bytes:string, nonce:string}
  | {state:'denied', code:string}
  | {state:'unknown'|'signing'}
export type Authority = {
  lookup(order:Order):Promise<Decision>
  sign(order:Order):Promise<Decision>
  reconcile(order:Order):Promise<boolean>
}
export type Chain = {
  strict?(intent:Intent,writer:Deployment,expiry?:number):Promise<number>
  payer(address:string):Promise<{nonce:bigint,available:bigint,busy?:boolean}>
  sponsor(address:string):Promise<{nonce:bigint,available:bigint,busy?:boolean}>
  estimate(origin:string):Promise<bigint>
  broadcast(bytes:string):Promise<string>
  observe(txId:string):Promise<'unknown'|'seen'|'included'>
}
export class SponsorError extends Error {}
export function amount(value:string) {
  if (typeof value!=='string' || !/^(0|[1-9][0-9]{0,19})$/.test(value) || BigInt(value)>0xffffffffffffffffn)
    throw new SponsorError('INVALID_AMOUNT')
  return BigInt(value)
}

export function fingerprint(order:Order) {
  return hash('sha256',JSON.stringify([order.id,commitment(order.terms),order.origin,order.fee]))
}

// Never accept a payer key, nonce or amount supplied separately by the merchant.
export async function inspectOrigin(q:Quote, origin:string) {
  if (q.payer === q.sponsor || q.payer === q.payee ||
      typeof origin !== 'string' || !/^(?:[a-f0-9]{2}){1,6144}$/.test(origin))
    throw new SponsorError('INVALID_ORIGIN')
  const tx = deserializeTransaction(origin)
  const sc = tx.auth.spendingCondition
  if (!isSingleSig(sc) || tx.auth.authType !== AuthType.Sponsored) throw new SponsorError('INVALID_ORIGIN')
  const key = nextVerification(tx.verifyBegin(),AuthType.Standard,sc.fee,sc.nonce,sc.keyEncoding,sc.signature.data)
  const publicKey = Buffer.from(key.pubKey.data).toString('hex')
  await verifyPaymentBytes(Buffer.from(origin,'hex'),q,publicKey,sc.nonce,issuerProof(q,tx))
  return {publicKey,nonce:sc.nonce,signature:sc.signature.data}
}

export async function inspectSigned(order:Order, result:Extract<Decision,{state:'signed'}>) {
  const {publicKey,nonce,signature} = await inspectOrigin(order.terms,order.origin)
  if (typeof result.bytes !== 'string' || !/^(?:[a-f0-9]{2}){1,6144}$/.test(result.bytes))
    throw new SponsorError('INVALID_SPONSOR')
  const tx = deserializeTransaction(result.bytes)
  const sc = tx.auth.spendingCondition
  if (!isSingleSig(sc) || sc.signature.data !== signature || tx.auth.authType !== AuthType.Sponsored ||
      tx.auth.sponsorSpendingCondition.fee !== amount(order.fee)) throw new SponsorError('INVALID_SPONSOR')
  await verifyPaymentBytes(Buffer.from(result.bytes,'hex'),order.terms,publicKey,nonce,issuerProof(order.terms,tx),
    {nonce:amount(result.nonce),maxFee:amount(order.fee)})
  return tx.txid()
}

export async function preflight(chain:Chain,q:Quote,origin:string,nonce:bigint) {
  if (q.settlement) {
    try { await strictHeight(chain,q,q.settlement,q.settlement.expiryHeight) }
    catch { throw new SponsorError('STRICT_UNAVAILABLE') }
  }
  const [,fee] = await Promise.all([checkPayer(chain,q,nonce),chain.estimate(origin)])
  if (typeof fee !== 'bigint' || fee<=0n) throw new SponsorError('DEPENDENCY_UNAVAILABLE')
  return fee
}

// The fee belongs to the persisted reservation. A subsequent market estimate
// is not a new spending authorization.
export async function checkPayer(chain:Chain,q:Quote,nonce:bigint) {
  const payer=await chain.payer(q.payer)
  if (typeof payer.available !== 'bigint' ||
      typeof payer.nonce !== 'bigint') throw new SponsorError('DEPENDENCY_UNAVAILABLE')
  if (payer.available < amount(q.amount)) throw new SponsorError('PAYER_INSUFFICIENT_SBTC')
  if (payer.busy || payer.nonce !== nonce) throw new SponsorError('PAYER_NONCE_MISMATCH')
}

// Each service supplies its own independent key. No reusable authorization is logged.
export function vault(key:Buffer) {
  if (key.length!==32) throw Error('INVALID_VAULT_KEY')
  return {
    seal(id:string,value:string) {
      const iv=randomBytes(12)
      const cipher=createCipheriv('aes-256-gcm',key,iv)
      cipher.setAAD(Buffer.from(id))
      const data=Buffer.concat([cipher.update(Buffer.from(value)),cipher.final()])
      return Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64')
    },
    open(id:string,value:string) {
      const data=Buffer.from(value,'base64')
      const cipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12))
      cipher.setAAD(Buffer.from(id))
      cipher.setAuthTag(data.subarray(12,28))
      return Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]).toString()
    },
  }
}
export * from './receipt.js'
