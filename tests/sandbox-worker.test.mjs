import test from 'node:test'
import assert from 'node:assert/strict'
import {hash} from 'node:crypto'
import worker from '../apps/sandbox/worker.mjs'
import {sandboxApi} from '../apps/worker/cloudflare/sandbox.mjs'
import policy from '../infra/sandbox/public.json' with {type:'json'}

const credential='a'.repeat(64)
const base='https://api.tollguard.dev/internal/v1/'+policy.operatorId+'/'+policy.merchantId
const get=(path,env,headers={})=>worker.fetch(new Request(policy.origin+path,{headers:{'cf-connecting-ip':'192.0.2.2',...headers}}),env)
test('M14.2 · merchant never forwards payment credentials, a source selector or raw IP',async()=>{
 let calls=0
 const env={CREDENTIAL:credential,IP_KEY:'b'.repeat(64),API:{async fetch(url,{headers,redirect}){
  assert.equal(redirect,"manual")
  calls++
  assert.equal(url,base+'/sandbox')
  assert.equal(headers.get('authorization'),'Bearer '+credential)
  assert.equal(headers.get('cf-connecting-ip'),null)
  assert.match(headers.get('x-sandbox-source'),/^[a-f0-9]{64}$/)
  assert.notEqual(headers.get('x-sandbox-source'),credential)
  return Response.json({...policy,quoteOnly:true,accepting:false})
 }}}
 const r=await get('/agent-pass',env,{authorization:'Bearer other','x-sandbox-source':credential})
 assert.equal(r.status,402)
 assert.equal(r.headers.get('tollguard-quote-only'),'true')
 assert.match(r.headers.get('cache-control'),/no-store/)
 assert.ok(!(await r.text()).includes(credential))
 for(const op of ['pay','resume'])assert.equal((await get('/agent-pass',env,{'tollguard-operation':op})).status,503)
 assert.equal((await get('/internal/v1',env)).status,404)
 assert.equal((await get('/agent-pass?price=1',env)).status,404)
 assert.equal(calls,1)
})
test('M14.2 · private entry refuses another credential, stage, merchant and payment route',async()=>{
 const cfg={OPERATOR:policy.operatorId,MERCHANT:policy.merchantId,AUTH_HASH:hash('sha256',credential),
  BACKEND:'https://tollguard-api.backend.amplify.app',PUBLISHABLE_KEY:'fixture',SERVICE_EMAIL:'fixture',SERVICE_PASSWORD:'fixture'}
 const check=(overrides={},token=credential,path='/sandbox')=>sandboxApi(new Request(base+path,
  {headers:{authorization:'Bearer '+token,'x-sandbox-source':credential}}),{SANDBOX_CONFIG:JSON.stringify({...cfg,...overrides})})
 assert.equal((await check({},'b'.repeat(64))).status,401)
 assert.equal((await check({MERCHANT:credential})).status,503)
 assert.equal((await check({BACKEND:'https://preview--tollguard-api.backend.amplify.app'})).status,503)
 assert.equal((await check({},credential,'/buyer/payments/'+credential)).status,404)
})
