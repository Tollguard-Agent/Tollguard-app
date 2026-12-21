// Exercises quote-only behavior with two new addresses. Payment signing is disabled.
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {privateKeyToPublic,randomPrivateKey} from '@stacks/transactions'
import {createTollguardClient,openPurchaseStore,stacksWallet} from '../../packages/sdk/dist/buyer.js'
import policy from '../../infra/sandbox/public.json' with {type:'json'}
import worker from '../sandbox/worker.mjs'
import {sandboxApi} from '../worker/cloudflare/sandbox.mjs'

const stage=process.argv[2]
assert.ok(['preview','production','public'].includes(stage))
const {origin,operatorId,merchantId,payee,sponsor,path}=policy
let request=fetch
if(stage!=='public'){
 const load=name=>JSON.parse(readFileSync('.secrets/sandbox-'+stage+'/'+name+'.json'))
 const bindings=load('api')
 const merchant={...load('merchant'),API:{fetch:(url,init)=>sandboxApi(new Request(url,init),bindings,stage==='preview')}}
 request=async(url,init)=>{
  const r=new Request(url,init)
  r.headers.set('cf-connecting-ip','192.0.2.1')
  return worker.fetch(r,merchant)
 }
}
const info=await request(origin+'/v1/sandbox',{redirect:'error',signal:AbortSignal.timeout(18000)})
assert.equal(info.status,200)
const actual=await info.json()
for(const [k,v] of Object.entries(policy))assert.equal(actual[k],v,k)
assert.equal(actual.accepting,false)
assert.equal(actual.quoteOnly,true)
assert.equal(actual.broadcast,false)
assert.equal(actual.payerDaily,2)
const price=await request(origin+path)
assert.equal(price.status,402)
assert.equal((await price.json()).amount,'125')
for(const cap of [124n,125n]){
 const dir=mkdtempSync(join(tmpdir(),'tg-m14-'))
 const store=openPurchaseStore({path:join(dir,'probe.sqlite'),key:randomBytes(32),agentId:'probe',create:true})
 try{
  const disabled=async()=>{throw Error('SIGNING_DISABLED')}
  const wallet=stacksWallet({publicKey:privateKeyToPublic(randomPrivateKey()),nextNonce:disabled,authorize:disabled})
  const client=createTollguardClient({origin,operatorId,merchantId,wallet,store,network:'testnet',
   resources:{[path]:{resource:'agent-pass',version:1,mode:'standard',depth:2,payee,sponsors:{managed:sponsor}}},
   async transport(url,init){
    assert.equal(init.headers['tollguard-operation'],'quote')
    const response=await request(url,init)
    assert.equal(response.status,402)
    assert.equal(response.headers.get('tollguard-quote-only'),'true')
    const message=JSON.parse(Buffer.from(response.headers.get('payment-required'),'base64'))
    assert.equal(message.accepts[0].extra.tollguard.terms.amount,'125')
    const replay=await request(url,init)
    assert.equal(replay.status,409)
    assert.equal((await replay.json()).error,'PROOF_REPLAY')
    return response
   }})
  const result=await client.get(path,{operationId:'probe',maxSats:cap})
  assert.equal(result.code,cap===124n?'LIMIT_EXCEEDED':'QUOTE_ONLY')
  console.log(stage,String(cap),result.code,'replay 409')
 }finally{store.close();rmSync(dir,{recursive:true,force:true})}
}
const blocked=await request(origin+path,{headers:{'tollguard-operation':'pay'}})
assert.equal(blocked.status,503)
assert.equal((await blocked.json()).error,'SANDBOX_PAUSED')
console.log(stage,'admission disabled')
