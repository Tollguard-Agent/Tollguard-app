import {readFileSync,unlinkSync} from 'node:fs'
import {resolve} from 'node:path'
import {randomUUID,randomBytes} from 'node:crypto'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {privateKeyToPublic,randomPrivateKey} from '@stacks/transactions'
import {paymentEndpoint} from '../../packages/sdk/dist/merchant.js'
import {stacksWallet,createTollguardClient,openPurchaseStore} from '../../packages/sdk/dist/buyer.js'
const {credential,operatorId,merchantId,payee,sponsor}=JSON.parse(readFileSync('.secrets/edge-preview/merchant.json'))
const host='http://127.0.0.1:18947',origin='https://merchant.example',resource='m09-standard',path='/'+resource
const config={origin,credential,base:host+'/internal/v1/'+operatorId+'/'+merchantId}
const paid=paymentEndpoint(config,{...config,path,resource,amountSats:125n,version:1}),status=paymentEndpoint(config)
assert.equal((await fetch(host+'/ready')).status,401)
const ready=await fetch(host+'/ready',{headers:{authorization:'Bearer '+credential},redirect:'error'})
assert.equal(ready.status,200)
assert.equal((await ready.json()).preview,true)
const operationId=randomUUID(),file=resolve('.secrets/edge-preview/'+operationId+'.db')
const store=openPurchaseStore({path:file,key:randomBytes(32),agentId:'edge',create:true})
let signs=0,served=0,replay
const payer=randomPrivateKey()
const wallet=stacksWallet({publicKey:privateKeyToPublic(payer),nextNonce:async()=>0n,authorize:async s=>{signs++;s.signOrigin(payer)}})
const serve=async()=>{served++;return new Response('protected')}
try{
 const client=createTollguardClient({origin,wallet,store,network:'testnet',operatorId,merchantId,
  resources:{[path]:{resource,version:1,mode:'standard',payee,depth:2,sponsors:{managed:sponsor}}},
  async transport(url,{headers}){
   const op=headers['tollguard-operation']
   const req={method:'GET',path:url.slice(origin.length),headers:new Headers(headers),body:false}
   const r=op==='status'?await status(req):await paid(req,serve)
   const data=await r.clone().json().catch(()=>({}))
   console.log(op,r.status,data.error??data.settlement??'',data.confirmations?.observed??'')
   if(op==='resume'){
    assert.match(r.headers.get('cache-control'),/private, no-store/)
    replay=req
   }
   return r
  }})
 let r=await client.get(path,{operationId,maxSats:125n})
 assert.equal(r.status,'pending',r.code)
 for(let n=0;n<8&&r.status==='pending';n++){
  await delay(r.retryAfterMs+200)
  r=await client.resume(operationId)
 }
 assert.equal(r.status,'delivered',r.code)
 assert.equal((await paid(replay,serve)).status,409)
 assert.equal(signs,1)
 assert.equal(served,1)
 console.log('OK preview: 125 sats, simulated chain, replay 409, one signature, one delivery')
}finally{store.close();unlinkSync(file)}
