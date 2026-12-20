import { commitment } from '@tollguard-stacks/protocol'
import { queue } from '@tollguard/storage'
import { strictHeight,inspectSigned,inspectOrigin,vault,type Authority,type Chain,type Order } from '@tollguard/sponsorship'

export type Route = {mode:'managed'|'byos',operatorId:string,sponsor:string,authority:Authority}
type Config = {jobs:ReturnType<typeof queue>,routes:Route[],chain:Chain,key:Buffer}
const denials=new Set(['SPONSOR_INSUFFICIENT_STX','SPONSOR_POLICY','PAYER_INSUFFICIENT_SBTC',
  'FEE_CHANGED','SPONSOR_BUSY','SPONSOR_NONCE_CONFLICT','PAYER_NONCE_MISMATCH',
  'SPONSOR_BUDGET_EXCEEDED','QUOTE_EXPIRED','STRICT_UNAVAILABLE','DEPENDENCY_UNAVAILABLE'])

export function worker({jobs,routes,chain,key}:Config) {
  const cipher=vault(key)
  return async function processNext(filter?:string,reconcile=false) {
    const job=await jobs.claim(filter,reconcile)
    if (!job) return false
    const {attempt_id:id,generation,terms:q}=job
    const update=(change:Parameters<typeof jobs.update>[2],release=true)=>jobs.update(id,generation,change,release)
    try {
      const route=routes.find(r=>r.mode===job.mode && r.sponsor===job.sponsor && r.operatorId===job.operator_id)
      if (!route) throw Error('MISSING_ROUTE')
      const {authority}=route
      const order:Order={id,terms:q,origin:cipher.open(id+':origin',job.origin_box),fee:String(job.fee)}
      if (commitment(q)!==job.commitment || q.sponsor!==job.sponsor || q.sponsorship!==job.mode ||
          q.operatorId!==job.operator_id || q.merchantId!==job.merchant_id || q.payId!==job.pay_id)
        throw Error('ORDER_CONFLICT')
      const payer=await inspectOrigin(q,order.origin)
      if (String(payer.nonce)!==job.payer_nonce) throw Error('NONCE_CONFLICT')
      let state=job.state, txId=job.tx_id
      if (reconcile) {
        // No sign or broadcast capability is used by this path, even on recovery.
        let decision=await authority.lookup(order)
        if (state==='signing' && (decision.state==='signing' || decision.state==='unknown') &&
            q.expires*1000<=Date.now()) {
          await authority.reconcile(order)
          decision=await authority.lookup(order)
        }
        if (state==='signing' && decision.state==='denied' && denials.has(decision.code)) {
          await update({state:'denied',error:decision.code})
          return true
        }
        if (decision.state!=='signed') {
          await update({state:state==='signing'?'signing':'review',error:'SIGNATURE_UNCERTAIN'})
          return true
        }
        const exact=await inspectSigned(order,decision)
        if (state!=='signing' && (txId!==exact || decision.nonce!==job.sponsor_nonce ||
            decision.bytes!==cipher.open(id+':signed',job.signed_box))) throw Error('TXID_MISMATCH')
        const recovered={txId:exact,nonce:decision.nonce,signedBox:cipher.seal(id+':signed',decision.bytes)}
        if (state==='signing' || state==='signed') {
          // A subsequent failure must never put recovered bytes back into the send queue.
          await update({...recovered,state:'review',error:'SIGNED_NOT_SENT'},false)
        }
        const observed=await chain.observe(exact)
        if (observed==='included' && await authority.reconcile(order)===true) {
          await update({state:'spent'})
        } else if (state==='submitted' || state==='broadcasting') {
          await update(observed==='unknown'?{state:'broadcasting',error:'BROADCAST_UNCERTAIN'}:{state:'submitted'})
        } else {
          await update({state:'review',error:job.error && state==='review'?job.error:'SIGNED_NOT_SENT'})
        }
        return true
      }
      let bytes:string|undefined
      if (state==='queued' || state==='signing') {
        if (state==='queued') {
          if (!await jobs.authorized(id) || q.expires*1000<=Date.now()) {
            await update({state:'denied',error:q.expires*1000<=Date.now()?'QUOTE_EXPIRED':'SPONSOR_POLICY'})
            return true
          }
          // Persist the uncertain boundary before contacting the wallet.
          await update({state:'signing'},false)
        }
        const decision=state==='queued' ? await authority.sign(order) : await authority.lookup(order)
        if (decision.state==='denied' && denials.has(decision.code)) {
          await update({state:'denied',error:decision.code})
          return true
        }
        if (decision.state!=='signed') {
          await update({state:'signing',error:'SIGNATURE_UNCERTAIN'})
          return true
        }
        txId=await inspectSigned(order,decision)
        bytes=decision.bytes
        await update({state:'signed',txId,nonce:decision.nonce,signedBox:cipher.seal(id+':signed',bytes)},false)
        state='signed'
      }
      if (state==='signed') {
        if (!await jobs.authorized(id) || q.expires*1000<=Date.now()) {
          await update({state:'review',error:'SIGNED_NOT_SENT'})
          return true
        }
        if (!bytes) {
          bytes=cipher.open(id+':signed',job.signed_box)
          if (await inspectSigned(order,{state:'signed',nonce:job.sponsor_nonce,bytes})!==txId)
            throw Error('TXID_MISMATCH')
        }
        if (q.settlement) {
          try { await strictHeight(chain,q,q.settlement,q.settlement.expiryHeight) }
          catch { await update({state:'review',error:'STRICT_UNAVAILABLE'});return true }
        }
        if (q.expires*1000<=Date.now()) {
          await update({state:'review',error:'SIGNED_NOT_SENT'})
          return true
        }
        // Another worker can only observe the exact txId after this transition.
        await update({state:'broadcasting'},false)
        if (await chain.broadcast(bytes)!==txId) throw Error('BROADCAST_UNCERTAIN')
        await update({state:'submitted'})
      } else if (state==='broadcasting' || state==='submitted') {
        const evidence=await chain.observe(txId)
        if (evidence==='included' && await authority.reconcile(order)===true) {
          // Only fee accounting. Even an aborted transfer can consume a fee.
          await update({state:'spent'})
        } else if (evidence==='unknown') {
          await update({state:'broadcasting',error:'BROADCAST_UNCERTAIN'})
        } else {
          await update({state:'submitted'})
        }
      }
    } catch {
      await jobs.retry(id,generation)
    }
    return true
  }
}
