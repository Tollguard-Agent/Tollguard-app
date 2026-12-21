import { hash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { Cl,deserializeTransaction,getAddressFromPrivateKey,PayloadType,privateKeyToPublic,signMessageHashRsv } from '@stacks/transactions'
import { commitment,type Quote } from '@tollguard-stacks/protocol'
import type { Chain } from './index.js'

export type StrictTerms=Extract<Quote,{mode:'strict'}>
export type Deployment=Omit<StrictTerms['settlement'],'expiryHeight'>
export type Intent=Pick<Quote,'operatorId'|'merchantId'|'payId'|'payer'>
export type Issuer={sign(q:StrictTerms):Promise<string>}

export function allowedWriter(q:StrictTerms,approved:Deployment[]) {
  const {expiryHeight,...writer}=q.settlement
  return approved.some(entry=>isDeepStrictEqual(entry,writer))
}

// Dedicated local issuer. Only accepts typed Strict offers for pinned deployments.
export function strictIssuer(keys:{operatorId:string,privateKey:string,writers:Deployment[]}[]):Issuer {
  const entries=keys.map(k=>{
    const pub=privateKeyToPublic(k.privateKey)
    const issuer=hash('sha256',typeof pub==='string'?Buffer.from(pub,'hex'):pub)
    if (!k.writers.length || k.writers.some(w=>w.issuerKeyId!==issuer))
      throw Error('ISSUER_CONFIG_MISMATCH')
    return {...k,address:getAddressFromPrivateKey(k.privateKey,'testnet')}
  })
  return {async sign(q) {
    const entry=entries.find(k=>k.operatorId===q.operatorId && allowedWriter(q,k.writers))
    if (!entry || q.mode!=='strict' || entry.address===q.sponsor || entry.address===q.payer ||
        q.payer===q.sponsor || q.payer===q.payee || q.expires*1000<=Date.now())
      throw Error('ISSUER_POLICY')
    return signMessageHashRsv({privateKey:entry.privateKey,messageHash:commitment(q)})
  }}
}

export function consumptionKey(q:Intent) {
  return Cl.tuple({operator:Cl.bufferFromHex(q.operatorId),merchant:Cl.bufferFromHex(q.merchantId),
    pay:Cl.bufferFromHex(q.payId)})
}

export function issuerProof(q:Quote,tx:ReturnType<typeof deserializeTransaction>) {
  if (!q.settlement) return undefined
  const sig=tx.payload.payloadType===PayloadType.ContractCall && tx.payload.functionArgs[1]
  if (!sig || sig.type!=='buffer' || typeof sig.value!=='string') throw Error('INVALID_ISSUER_PROOF')
  return sig.value
}

export async function strictHeight(chain:Chain,intent:Intent,writer:Deployment,expiry?:number) {
  if (!chain.strict) throw Error('STRICT_UNAVAILABLE')
  const height=await chain.strict(intent,writer,expiry)
  if (!Number.isSafeInteger(height) || height<1 || (expiry!==undefined &&
      (!Number.isSafeInteger(expiry) || expiry-height<4 || expiry-height>24))) throw Error('STRICT_MARGIN')
  return height
}
