import test from 'node:test'
import assert from 'node:assert/strict'
import {hash} from 'node:crypto'
import live from '../apps/worker/cloudflare/api-live.mjs'
import sponsor from '../apps/worker/cloudflare/sponsor-live.mjs'
import observer from '../apps/worker/cloudflare/observer-live.mjs'
import {checked} from '../apps/worker/cloudflare/edge.mjs'
const credential='c'.repeat(64)
const env={AUTH_HASH:hash('sha256',credential),MERCHANT:'m',OPERATOR:'o'}
const url='https://api.tollguard.dev/internal/v1/o/m/'
const headers={authorization:'Bearer '+credential}
test('testnet cannot run synthetic work or accept an origin, even with a valid credential',async()=>{
 for(const role of [sponsor,observer]){
  const res=await role.fetch(new Request('https://internal/run',{method:'POST'}),env)
  assert.equal(res.status,403)
 }
 for(const path of ['buyer/payments/'+credential,'buyer/offers','payments/'+credential+'/finish']){
  const req=new Request(url+path,{headers,method:'POST'})
  const res=await live.fetch(req,env)
  assert.equal(res.status,503)
  assert.equal((await res.json()).error,'BROADCAST_DISABLED')
  assert.match(res.headers.get('cache-control'),/no-store/)
 }
 assert.equal((await live.fetch(new Request(url),env)).status,401)
 assert.equal((await live.fetch(new Request(url.replace('/m/','/other/'),{headers}),env)).status,404)
 assert.throws(()=>checked({BACKEND:'https://tollguard-api.backend.amplify.app'},true),/WRONG_STAGE/)
 assert.throws(()=>checked({BACKEND:'https://test--tollguard-api.backend.amplify.app'},false),/WRONG_STAGE/)
})
