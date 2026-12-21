// Standalone SDK buyer. Only the public policy, buyer wallet and its own journal are required.
import {randomBytes,createPrivateKey,hash,generateKeyPairSync} from 'node:crypto'
import {resolve} from 'node:path'
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs'
import {privateKeyToPublic} from '@stacks/transactions'
import {signGet} from '@tollguard-stacks/protocol'
import {testnetNode} from '@tollguard/sponsorship'
import {createTollguardClient,openPurchaseStore,stacksWallet} from '../../packages/sdk/dist/buyer.js'
import {journal} from '../../packages/sdk/dist/purchases.js'
process.umask(0o077)
const cmd=process.argv[2],buy=cmd==='buy'
const cloud=process.argv[4]==='cloud'
const sandbox=cloud||process.argv[4]==='sandbox'
const dir=resolve(cloud?'.secrets/m14-buyer':sandbox?'.secrets/m13-buyer':'.secrets/demo-buyer')
const attempt=process.argv[3]??'001'
if((sandbox&&!cloud&&attempt!=='001')||!/^00[1-3]$/.test(attempt))throw Error('BAD_ATTEMPT')
const operationId='agent-pass-'+attempt,origin=sandbox?'https://sandbox.tollguard.dev':'https://demo.tollguard.dev',path='/agent-pass'
const ensure=(ok,msg)=>{if(!ok)throw Error(msg)}
const buyer=JSON.parse(readFileSync('.secrets/demo-buyer/policy.json'))
const {payer,publicKey}=buyer
const policy=sandbox?JSON.parse(readFileSync(cloud?'infra/sandbox/cloud.json':'infra/sandbox/public.json')):buyer
const {operatorId,merchantId,payee,sponsor}=policy
const node=testnetNode('https://api.testnet.hiro.so',false)
let signed=false,served=0
const wallet=stacksWallet({publicKey,async nextNonce(){
 const state=await node.payer(payer)
 ensure(buy&&!state.busy&&state.available>=125n,'PAYER_UNAVAILABLE')
 return state.nonce
},async authorize(tx,q){
 ensure(buy&&!signed&&q.amount==='125'&&q.payer===payer&&q.sponsor===sponsor&&q.payee===payee&&q.mode==='standard'&&q.sponsorship==='managed','SIGNING_DISABLED')
 const key=readFileSync('.secrets/m09/payer.key','utf8').trim()
 ensure(privateKeyToPublic(key)===publicKey,'INVALID_WALLET')
 signed=true
 tx.signOrigin(key)
}})
async function run(){
 if(sandbox&&buy){
  const res=await fetch(origin+'/v1/sandbox',{redirect:'error',signal:AbortSignal.timeout(10000)})
  const remote=await res.json()
  ensure(res.ok&&remote.accepting===true&&(!cloud||remote.broadcast===true&&remote.quoteOnly===false&&Date.parse(remote.until)>Date.now()+120000)&&remote.payerDaily===2&&remote.amountSats==='125'&&remote.depth===2&&
   Object.entries(policy).every(([k,v])=>remote[k]===v),'SANDBOX_POLICY')
  if(attempt==='001')mkdirSync(dir,{mode:0o700})
 }
 if(cmd==='probe'){
  const headers=await signGet(origin+path,'quote',{'tollguard-merchant':merchantId,'tollguard-payer':payer,
   'tollguard-purchase-id':randomBytes(32).toString('hex')},generateKeyPairSync('ed25519').privateKey)
  const res=await fetch(origin+path,{headers,redirect:'error',signal:AbortSignal.timeout(15000)})
  const error=(await res.json()).error
  console.log(res.status,error)
  ensure(res.status===503&&error==='BROADCAST_DISABLED','UNEXPECTED_GATE')
  return
 }
 ensure(['buy','resume','verify','status'].includes(cmd),'BAD_COMMAND')
 if(buy&&attempt==='001')writeFileSync(dir+'/journal.key',randomBytes(32),{flag:'wx',mode:0o600})
 const store=openPurchaseStore({path:dir+'/buyer.sqlite',key:readFileSync(dir+'/journal.key'),agentId:'independent-demo',create:buy&&attempt==='001'})
 try{
  const client=createTollguardClient({wallet,store,operatorId,merchantId,origin,network:'testnet',
   resources:{[path]:{resource:'agent-pass',version:1,mode:'standard',payee,depth:2,sponsors:{managed:sponsor}}},
   async transport(url,init){
    ensure(new URL(url).origin===origin,'UNTRUSTED_URL')
    const r=await fetch(url,init)
    console.log(init.headers['tollguard-operation'],r.status)
    if(r.status>=400&&r.status!==402)console.log('error',(await r.clone().json().catch(()=>({}))).error)
    if(url===origin+path&&r.status===200){
     served++
     ensure(r.headers.get('cache-control')?.includes('no-store')&&r.headers.get('cache-control')?.includes('private')&&r.headers.get('vary')?.toLowerCase().includes('payment-signature'),'CACHE_POLICY')
    }
    return r
   }})
  if(buy){
   ensure(!journal(store).read(operationId),'OPERATION_EXISTS')
   if(attempt!=='001'){
    const previous=journal(store).read('agent-pass-00'+(Number(attempt)-1))?.purchase
    ensure(previous?.phase==='submitted','MISSING_PREVIOUS')
    const v=await client.inspect('agent-pass-00'+(Number(attempt)-1))
    ensure(v.settlement==='failed'&&!v.txId&&v.delivery==='ungranted'&&!v.incident,'UNCERTAIN')
   }
   const result=await client.get(path,{operationId,maxSats:125n})
   const q=journal(store).read(operationId)?.purchase.quote
   if(q)console.log('payId',q.payId)
   ensure(result.status==='pending'&&signed&&!served,result.code??'ADMISSION_FAILED')
   return
  }
  const before=await client.inspect(operationId)
  console.log(before)
  if(cmd==='status')return
  if(cmd==='verify')ensure(before.delivery==='served'&&before.txId&&!before.incident,'NOT_SERVED')
  else ensure(!before.incident&&before.settlement==='confirmed'&&before.observed>=2,'UNCONFIRMED')
  if(cmd==='resume'){
   const r=await client.resume(operationId)
   ensure(r.status==='delivered'&&served===1&&r.receipt.transaction===before.txId,r.code??'DELIVERY_FAILED')
   const pass=await r.response.json()
   ensure(pass.product==='agent-pass'&&pass.network===before.network&&typeof pass.passId==='string','INVALID_RESOURCE')
   writeFileSync(dir+'/pass.json',JSON.stringify(pass),{flag:'wx'})
   console.log({served,passDigest:hash('sha256',JSON.stringify(pass))})
  }
  const final=await client.inspect(operationId)
  ensure(final.delivery==='served'&&!final.incident,'UNCERTAIN')
  const {secret,quote:q}=journal(store).read(operationId).purchase.retained
  const headers=await signGet(origin+path,'resume',{'tollguard-merchant':merchantId,'tollguard-payer':payer,'tollguard-purchase-id':q.purchaseId,
   'tollguard-resume':q.payId},createPrivateKey({key:Buffer.from(secret,'base64'),format:'der',type:'pkcs8'}))
  const replay=await fetch(origin+path,{headers,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)})
  const error=(await replay.json()).error
  ensure(replay.status===409&&error==='PAYMENT_REPLAY','REPLAY_CHECK_FAILED')
  console.log({final,replay:replay.status,error})
 }finally{store.close()}
}
run().catch(e=>{console.error(/^[A-Z_]+$/.test(e.message)?e.message:'AGENT_FAILED');process.exitCode=1})
