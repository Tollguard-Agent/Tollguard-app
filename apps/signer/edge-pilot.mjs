import {fork} from 'node:child_process'
import {randomBytes,createPrivateKey} from 'node:crypto'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {once} from 'node:events'
import {privateKeyToPublic} from '@stacks/transactions'
import {commitment,unsignedPayment,signGet} from '@tollguard-stacks/protocol'
import {remoteAuthority,testnetNode} from '@tollguard/sponsorship'
import {openPurchaseStore,stacksWallet,createTollguardClient} from '../../packages/sdk/dist/buyer.js'
import {journal} from '../../packages/sdk/dist/purchases.js'
import {paymentEndpoint} from '../../packages/sdk/dist/merchant.js'
import {root,read,write,check} from './m09.mjs'
import {base,home,get,config} from './standard.mjs'
import {validate,origin,resource,funds,policy} from '../worker/cloudflare/pilot.mjs'
import {checked} from '../worker/cloudflare/edge.mjs'
import {ceiling,processOrder} from '../worker/edge-jobs.mjs'

process.umask(0o077)
const dir=join(root,'edge-production')
check(dir,true)
const file=name=>JSON.parse(read(dir,name+'.json'))
const env=file('sponsor'),merchant=file('merchant')
const {operatorId,merchantId,credential,payee,sponsor}=merchant
const backend={base:'https://api.tollguard.dev/internal/v1/'+operatorId+'/'+merchantId,credential,origin}
const path='/'+resource,operationId='m09-edge-standard-125'
const chain=testnetNode(base,false)
const ensure=(v,msg)=>{if(!v)throw Error(msg)}
async function request(route,method='GET'){
 const r=await fetch(backend.base+route,{method,headers:{authorization:'Bearer '+credential},
  redirect:'error',signal:AbortSignal.timeout(25000)})
 const body=await r.json()
 ensure(r.ok,body.error||'API_UNAVAILABLE')
 return body
}
async function isolated(action,q,fn){
 const child=fork(new URL('./edge-owner.mjs',import.meta.url),[action,q.payId,commitment(q),policy(q).resource],
  {env:{PATH:process.env.PATH},execArgv:['--use-system-ca'],silent:true})
 try{
  const ready=await new Promise((resolve,reject)=>{
   const timeout=setTimeout(()=>reject(Error('SIGNER_TIMEOUT')),15000).unref()
   child.once('message',()=>clearTimeout(timeout))
   child.once('message',resolve)
   child.once('exit',()=>reject(Error('OWNER_EXITED')))
   child.once('error',reject)
  })
  const {worker}=config(JSON.parse(read(home,'plan.json')))
  const client=remoteAuthority(worker.routes[0].endpoint,{ca:get('server.pem'),cert:get('client.pem'),key:get('client.key')})
  return await fn(client,ready)
 }finally{
  if(child.connected){const done=once(child,'exit');child.disconnect();await done}
 }
}
async function checkPilot(active){
 const r=await request('/preflight')
 ensure(r.writes===active&&!r.broadcast,'WRONG_GATE')
 const q=r.quote
 validate(q,env)
 const local=await funds(chain,env,q,r.payerNonce)
 ensure(local.sponsorNonce===r.sponsorNonce&&local.fee===r.fee,'STALE_PREFLIGHT')
 const tx=await unsignedPayment(q,env.PUBLIC_KEY,BigInt(r.payerNonce))
 return isolated('lookup',q,async(client,{spent,busy,day})=>{
  const decision=await client.lookup({terms:q,id:q.payId,origin:tx.serialize(),fee:r.fee})
  ensure(decision.state==='unknown'&&!busy,'SPONSOR_BUSY')
  ensure(BigInt(spent)+BigInt(r.fee)<=ceiling(),'SPONSOR_BUDGET_EXCEEDED')
  for(const role of ['sponsor','recovery']){
   const db=checked(file(role),false)
   const user=await db('tg_identity',{capability:role})
   ensure(user.operatorId===operatorId&&user.merchantId===merchantId&&user.writes===active,'WRONG_ROLE')
  }
  console.log({height:r.height,amountSats:q.amount,...local,day,spent,ceiling:String(ceiling()),
   mtlsLookup:true,writes:r.writes,signed:false,broadcast:false})
 })
}
async function purchase(send){
 if(send){
  await checkPilot(true)
  write(dir,'pilot.key',randomBytes(32).toString('hex'))
 }
 const store=openPurchaseStore({path:join(dir,'pilot.sqlite'),key:Buffer.from(read(dir,'pilot.key'),'hex'),agentId:operationId,create:send})
 try{
  const route=paymentEndpoint(backend,{...backend,path,resource,amountSats:125n,version:1,waitMs:8000})
  const status=paymentEndpoint(backend)
  let signed=false,served=0
  const wallet=stacksWallet({publicKey:env.PUBLIC_KEY,async nextNonce(){
   const state=await chain.payer(env.PAYER)
   ensure(send&&!state.busy&&state.available>=125n,'PAYER_NOT_READY')
   return state.nonce
  },async authorize(tx,q){
   validate(q,env)
   ensure(send&&!signed,'UNAUTHORIZED')
   const key=read(home,'payer.key')
   ensure(privateKeyToPublic(key)===env.PUBLIC_KEY,'WRONG_WALLET')
   signed=true
   tx.signOrigin(key)
  }})
  const client=createTollguardClient({origin,wallet,store,network:'testnet',operatorId,merchantId,
   resources:{[path]:{resource,version:1,mode:'standard',payee,depth:2,sponsors:{managed:sponsor}}},
   async transport(target,{headers}){
    ensure(target.startsWith(origin+'/'),'INVALID_TARGET')
    const req={method:'GET',path:target.slice(origin.length),headers:new Headers(headers),body:false}
    const response=await (req.path===path?route(req,async()=>{ensure(++served===1,'REPLAY');return new Response('M09 paid')}):status(req))
    console.log(headers['tollguard-operation'],response.status)
    return response
   }})
  if(send){
   const p=await client.get(path,{operationId,maxSats:125n})
   ensure(p.status==='pending',p.code||'SUBMISSION_UNCERTAIN')
  }
  const purchase=journal(store).read(operationId)?.purchase
  const q=purchase?.quote??purchase?.retained?.quote
  ensure(q&&(!send||purchase.phase==='submitted'),'NO_PENDING_ORDER')
  validate(q,env)
  const run=recover=>isolated(recover?'recover':'sign',q,authority=>processOrder({q,env,authority,recover,
   key:Buffer.from(file('api').VAULT,'hex'),chain:recover?chain:testnetNode(base,true),
   db:checked(file(recover?'recovery':'sponsor'),false)}))
  if(send)ensure(await run(false)==='submitted','RECONCILE_BEFORE_RETRY')
  let accounting=send?'submitted':await run(true)
  for(let i=0;i<60;i++){
   await sleep(4000)
   const v=await request('/payments/'+q.payId+'/observe','POST')
   ensure(!v.incident,'CHAIN_INCIDENT')
   const view=await client.inspect(operationId)
   console.log({payId:q.payId,txId:view.txId,settlement:view.settlement,observed:view.observed,delivery:view.delivery})
   ensure(!view.incident&&view.settlement!=='failed','SETTLEMENT_FAILED')
   if(view.settlement!=='confirmed')continue
   if(purchase.phase==='closed'){ensure(view.delivery==='served','DELIVERY_UNCERTAIN');break}
   ensure(view.delivery==='ungranted','DELIVERY_UNCERTAIN')
   const r=await client.resume(operationId)
   if(r.status==='pending')continue
   ensure(r.status==='delivered'&&served===1&&await r.response.text()==='M09 paid',r.code||'DELIVERY_FAILED')
   ensure(view.observed>=2&&r.receipt.transaction===view.txId,'STATUS_MISMATCH')
   console.log({payId:q.payId,txId:r.receipt.transaction,served,cache:r.response.headers.get('cache-control')})
   break
  }
  if(accounting!=='spent')accounting=await run(true)
  console.log({accounting})
  ensure(accounting==='spent'||(!send&&accounting==='unclaimed'&&purchase.phase==='closed'),'RECOVERY_PENDING')
  ensure(purchase.phase==='closed'||served===1,'PENDING_CONFIRMATIONS')
  const final=await client.inspect(operationId)
  ensure(final.settlement==='confirmed'&&final.observed>=2&&!final.incident&&final.delivery==='served','DELIVERY_UNCERTAIN')
  const secret=purchase.secret??purchase.retained.secret
  const proof=await signGet(origin+path,'resume',{'tollguard-merchant':merchantId,'tollguard-payer':env.PAYER,
   'tollguard-purchase-id':q.purchaseId,'tollguard-resume':q.payId},
   createPrivateKey({key:Buffer.from(secret,'base64'),type:'pkcs8',format:'der'}))
  let extra=0
  const replay=await route({method:'GET',path,headers:new Headers(proof),body:false},async()=>{extra++;throw Error('REPLAY')})
  const reason=(await replay.json()).error
  ensure(replay.status===409&&reason==='PAYMENT_REPLAY'&&extra===0,'REPLAY_CHECK_FAILED')
  console.log({final,replay:replay.status,reason,extra})
 }finally{store.close()}
}
export {isolated,request,checkPilot}
const cmd=process.argv[2]
if(import.meta.main)try{
 ensure(process.argv.length===3,'INVALID_COMMAND')
 if(cmd==='check')await checkPilot(false)
 else if(cmd==='recover')await purchase(false)
 else if(cmd==='send-125'&&process.env.TOLLGUARD_ENABLE_TESTNET_BROADCAST==='yes')await purchase(true)
 else throw Error('BROADCAST_DISABLED')
}catch(e){console.error(/^[A-Z_]+$/.test(e.message)?e.message:'PILOT_FAILED');process.exitCode=1}
