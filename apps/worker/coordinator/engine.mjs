import {validate} from './policy.mjs'
import {amount,fingerprint,inspectOrigin,inspectSigned,preflight,vault,SponsorError} from '@tollguard/sponsorship'

const ensure=(ok,code)=>{if(!ok)throw Error(code)}
const terminal=new Set(['denied','spent'])
const reasons=new Set(['PAYER_DAILY_LIMIT','SPONSOR_INSUFFICIENT_STX','SPONSOR_POLICY','PAYER_INSUFFICIENT_SBTC',
 'FEE_CHANGED','SPONSOR_BUSY','SPONSOR_NONCE_CONFLICT','PAYER_NONCE_MISMATCH','SPONSOR_BUDGET_EXCEEDED','QUOTE_EXPIRED'])

// Only the wallet's alarm runs this loop. RPCs can wake it, never supply a transaction.
export function coordinator({policy,db,ledger,authority,chain,key,clock=Date.now}){
 const {operatorId,merchantId,origin,path,payee,sponsor}=policy
 const cipher=vault(key)
 async function head(id){
  const h=await db('tg_sponsor_head',id?{attemptId:id}:{})
  ensure(h.operatorId===operatorId&&h.merchantId===merchantId&&h.sponsor===sponsor&&(!id||h.attemptId===id),'SCOPE_MISMATCH')
  return h
 }
 async function tick(){
  const active=ledger.active()
  const h=await head(active?.id)
  if(!h.attemptId)return 'idle'
  const id=h.attemptId
  ensure(/^[a-f0-9]{64}$/.test(id),'BAD_ID')
  if(terminal.has(h.state)){ledger.finish(h);return h.state}
  if(h.state==='review')return 'review'
  if(!h.enabled&&['queued','signed'].includes(h.state))return 'paused'
  const j=await db('tg_claim',{mode:'sponsor',attemptId:id})
  if(!j.claimed)return 'waiting'
  const q=j.terms
  ensure(j.payId===id&&q.payId===id&&validate(q,policy)===j.commitment&&
   j.fee===h.fee&&j.state===h.state,'ORDER_CONFLICT')
  const wait=async()=>{
   await db('tg_sponsor_yield',{attemptId:id,generation:j.generation})
   return 'waiting'
  }
  const fee=amount(j.fee)
  const order={id,terms:q,origin:cipher.open(id+':origin',j.originBox),fee:j.fee}
  const digest=fingerprint(order)
  const payer=await inspectOrigin(q,order.origin)
  ensure(String(payer.nonce)===j.payerNonce&&(!active||active.digest===digest),'ORDER_CONFLICT')
  const expired=()=>q.expires*1000<=clock()
  const progress=async(state,extra={})=>{
   const result=await db('tg_progress',{attemptId:id,generation:j.generation,mode:'sponsor',state,...extra})
   ensure(result.state===state,'INVALID_TRANSITION')
   if(terminal.has(state)&&ledger.active())ledger.finish(await head(id))
   return state
  }
  const deny=async code=>{
   ensure(reasons.has(code),'UNCERTAIN_DENIAL')
   await progress('denied')
   return code
  }
  let hold=active,decision
  if(j.state==='queued'){
   if(expired())return deny('QUOTE_EXPIRED')
   if(fee<1n||fee>10000n||q.issued*1000>clock())return deny('SPONSOR_POLICY')
   const wallet=await chain.sponsor(sponsor)
   if(wallet.busy||typeof wallet.nonce!=='bigint')return deny('SPONSOR_NONCE_CONFLICT')
   if(typeof wallet.available!=='bigint'||wallet.available<fee)return deny('SPONSOR_INSUFFICIENT_STX')
   try{
    if(await preflight(chain,q,order.origin,payer.nonce)>fee)return deny('FEE_CHANGED')
   }catch(e){if(e instanceof SponsorError&&reasons.has(e.message))return deny(e.message);throw e}
   if(expired())return deny('QUOTE_EXPIRED')
   const conflict=ledger.reserve({id,digest,payer:q.payer,nonce:String(wallet.nonce),fee:Number(fee)})
   if(conflict)return deny(conflict)
   hold=ledger.active()
   await progress('signing')
   if(expired()||!(await head(id)).enabled)return deny(expired()?'QUOTE_EXPIRED':'SPONSOR_POLICY')
   ledger.transition(id,'reserved','signing')
   decision=await authority.signReserved(order,hold.nonce)
  }else{
   ensure(hold,'MISSING_HOLD')
   if(j.state==='signing'){
    if(hold.phase==='reserved')return deny('SPONSOR_POLICY') // lost DB acknowledgement, no signing call
    decision=await authority.lookup(order)
    if(expired()&&['unknown','signing'].includes(decision.state)){
     await authority.reconcile(order)
     decision=await authority.lookup(order)
    }
   }
  }
  if(['broadcasting','submitted'].includes(j.state)){
   ensure(hold.phase==='broadcasting'&&hold.tx===j.txId&&hold.nonce===j.sponsorNonce,'TX_MISMATCH')
   const evidence=await chain.observe(hold.tx)
   if(evidence==='included'&&await authority.reconcile(order)===true)return progress('spent')
   if(evidence==='seen'&&j.state==='broadcasting')return progress('submitted')
   return wait()
  }
  if(j.state==='signed')decision={state:'signed',bytes:cipher.open(id+':signed',j.signedBox),nonce:j.sponsorNonce}
  if(decision?.state==='denied'&&ledger.active().phase==='signing')return deny(decision.code)
  if(decision?.state!=='signed')return wait()
  ensure(decision.nonce===hold.nonce,'SPONSOR_NONCE_CONFLICT')
  const txId=await inspectSigned(order,decision)
  if(ledger.active().phase==='signing')ledger.transition(id,'signing','signed',txId)
  ensure(ledger.active().tx===txId,'TX_MISMATCH')
  if(j.state!=='signed')await progress('signed',{txId,sponsorNonce:hold.nonce,signedBox:cipher.seal(id+':signed',decision.bytes)})
  else ensure(j.txId===txId,'TX_MISMATCH')
  // This marker can only be reached once. An uncertain send is observed, never repeated.
  if(ledger.active().phase!=='signed'||expired())return progress('review')
  const current=await head(id)
  if(!current.enabled||current.state!=='signed'||current.txId!==txId||current.sponsorNonce!==hold.nonce)return progress('review')
  ledger.transition(id,'signed','broadcasting')
  await progress('broadcasting')
  if(expired())return progress('review')
  ensure(await chain.broadcast(decision.bytes)===txId,'BROADCAST_UNCERTAIN')
  return progress('submitted')
 }
 let running
 return ()=>running??=tick().finally(()=>{running=undefined})
}
