import {worker} from './dist/index.js'
import {commitment} from '@tollguard/protocol'
import {validate} from './cloudflare/pilot.mjs'

// Additional allowance is confined to the one M09 operation and the approved UTC day.
export const ceiling=day=>day==='2026-12-20'?17879n:10000n

export async function processOrder({db,env,q,authority,chain,key,recover}){
 validate(q,env)
 const id=q.payId,mode=recover?'recovery':'sponsor'
 const forbidden=async()=>{throw Error('RECOVERY_ONLY')}
 let state='unclaimed',generation
 const jobs={
  async claim(filter,reconciliation){
   if(filter!==id||reconciliation!==recover)throw Error('WRONG_MODE')
   const j=await db('tg_claim',{attemptId:id,mode})
   if(!j.claimed)return
   if(j.payId!==id||commitment(q)!==j.commitment||commitment(j.terms)!==j.commitment||
    BigInt(j.fee)>10000n||BigInt(j.fee)<=0n||(!recover&&j.state!=='queued'))throw Error('ORDER_CONFLICT')
   generation=j.generation
   state=j.state
   return {attempt_id:id,generation,state,terms:j.terms,pay_id:id,operator_id:q.operatorId,merchant_id:q.merchantId,
    mode:q.sponsorship,sponsor:q.sponsor,commitment:j.commitment,fee:j.fee,origin_box:j.originBox,
    signed_box:j.signedBox,tx_id:j.txId,payer_nonce:j.payerNonce,sponsor_nonce:j.sponsorNonce}
  },
  async authorized(attemptId){
   // tg_progress also checks the locked sponsor route before signing and sending.
   return !recover&&attemptId===id&&(await db('tg_identity',{capability:'sponsor'})).writes===true
  },
  async update(attemptId,g,change){
   if(g!==generation||attemptId!==id)throw Error('STALE_WORKER')
   if(recover&&['submitted','broadcasting','signing','review'].includes(change.state)&&
    (state===change.state||state==='submitted'&&change.state==='broadcasting'))return
   const r=await db('tg_progress',{attemptId,generation,mode,state:change.state,txId:change.txId,
    sponsorNonce:change.nonce,signedBox:change.signedBox})
   if(r.state!==change.state)throw Error('INVALID_TRANSITION')
   state=r.state
  },
  async retry(){throw Error('RECOVERY_REQUIRED')}
 }
 const run=worker({jobs,key,chain:recover?{...chain,broadcast:forbidden}:chain,
  routes:[{mode:'managed',operatorId:q.operatorId,sponsor:q.sponsor,authority:recover?{...authority,sign:forbidden}:authority}]})
 await run(id,recover)
 return state
}
