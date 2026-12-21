import {isDeepStrictEqual} from 'node:util'
import {commitment,deliveryHash,verifyGet,paymentOption} from '@tollguard-stacks/protocol'
import {inspectOrigin,vault} from '@tollguard/sponsorship'
import {terms as makeTerms,local,demo,policy} from '../worker/cloudflare/pilot.mjs'

export const payments=driver=>(async(req,env,ctx,path,db,reply)=>{
 const post=req.method==='POST'
 const match=/^(buyer\/)?payments\/([a-f0-9]{64})(\/delivery|\/finish)?$/.exec(path)
 const payId=match?.[2]
 const bad=()=>reply(400,{error:'INVALID_REQUEST'})
 if(!match&&path!=='buyer/offers')return bad()
 if(post&&!(Number(req.headers.get('content-length'))>0&&Number(req.headers.get('content-length'))<=2048))return bad()
 const body=post?await req.json():{}
 const proof=Object.fromEntries([...req.headers].filter(([k])=>k.startsWith('tollguard-')||['signature-input','signature','payment-signature'].includes(k)))
 const finish=post&&!match?.[1]&&match?.[3]==='/finish'
 if(!finish&&proof['tollguard-merchant']!==env.MERCHANT)return bad()
 const payer=proof['tollguard-payer'],purchaseId=proof['tollguard-purchase-id']
 if(path==='buyer/offers'){
  const target=driver.target??(driver.publicDemo&&body.url===demo.url?demo:local)
  const {url,resource}=target
  if(!post||body.url!==url||body.mode!=='standard'||body.resource!==resource)return bad()
  const key=deliveryHash(proof['tollguard-delivery-key'])
  await verifyGet(url,'quote',proof,key,async()=>true)
  const terms=makeTerms(env,payer,purchaseId,key,target)
  driver.validate?.(terms,env)
  const offer={terms,resource,commitment:commitment(terms)}
  await db('tg_issue',offer)
  driver.trace?.(terms.payId,'issued')
  return reply(200,offer)
 }
 const view=await db('tg_context',{payId}),q=view.terms
 if(q.payId!==payId||q.operatorId!==env.OPERATOR||q.merchantId!==env.MERCHANT||commitment(q)!==view.commitment)return bad()
 const {origin,url}=driver.target??policy(q)
 driver.validate?.(q,env)
 const ref={payId,commitment:view.commitment,txId:view.txId}
 if(finish){
  const result=await db('tg_finish',{...ref,token:body.token,outcome:body.outcome})
  driver.trace?.(payId,body.outcome)
  return reply(200,result)
 }
 if(!match[1]||payer!==q.payer||purchaseId!==q.purchaseId)return bad()
 if(req.method==='GET'&&!match[3]){
  await verifyGet(origin+'/v1/payments/'+payId,'status',proof,q.deliveryHash,(_,nonce)=>db('tg_status_nonce',{payId,nonce}))
  const {delivery,settlement,incident,observed,txId}=driver.refresh?await driver.refresh(view):view
  const denied=view.state==='denied'&&settlement==='failed'&&!txId&&!incident&&delivery==='ungranted'
  return reply(200,{...(denied?{error:view.error??'SPONSOR_DENIED',broadcast:false}:{}),payId,delivery,settlement,incident,txId:txId??undefined,mode:q.mode,network:'stacks:2147483648',
   quote:view.state?'admitted':'issued',confirmations:{observed,required:q.depth},canResume:settlement==='confirmed'&&!incident&&delivery==='ungranted'})
 }
 if(!post||body.url!==url||body.resourceHash!==q.resourceHash||body.mode!==q.mode||match[3]==='/finish')return bad()
 const resume=match[3]==='/delivery'
 let nonce
 await verifyGet(url,resume?'resume':'pay',proof,q.deliveryHash,async(_,n)=>{nonce=n;return true})
 if(resume){
  if(proof['tollguard-resume']!==payId)return bad()
  const grant=await db('tg_reserve',{...ref,nonce})
  if(grant.token||grant.error==='PAYMENT_REPLAY')driver.trace?.(payId,grant.token?'reserved':'replay')
  if(!grant.token)return reply(409,grant)
  return reply(200,{token:grant.token,receipt:{success:true,network:'stacks:2147483648',transaction:grant.transaction,payer,amount:q.amount}})
 }
 if(q.expires*1000<=Date.now())return reply(410,{error:'QUOTE_EXPIRED'})
 const msg=JSON.parse(Buffer.from(proof['payment-signature'],'base64'))
 if(msg.x402Version!==2||msg.payload.payId!==payId||!isDeepStrictEqual(msg.accepted,paymentOption(q)))return bad()
 const raw=Buffer.from(msg.payload.transaction,'base64')
 if(raw.toString('base64')!==msg.payload.transaction)return bad()
 const bytes=raw.toString('hex'),checked=await inspectOrigin(q,bytes)
 const fee=await driver.fee(env,q,checked.nonce,bytes).catch(e=>{
  driver.trace?.(payId,'preflight_failed',e.message)
  throw e
 })
 driver.trace?.(payId,'estimate',undefined,fee)
 const attemptId=payId,originBox=vault(Buffer.from(env.VAULT,'hex')).seal(attemptId+':origin',bytes)
 await db('tg_admit',{attemptId,payId,commitment:view.commitment,nonce,originBox,payerNonce:String(checked.nonce),fee})
  .catch(e=>{driver.trace?.(payId,'admission_failed',e.message);throw e})
 driver.trace?.(payId,'admitted',undefined,fee)
 if(driver.after)ctx.waitUntil(driver.after(env,attemptId,payId))
 return reply(202,{payId,quote:'admitted'})
})
