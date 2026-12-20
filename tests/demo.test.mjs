import test from 'node:test'
import assert from 'node:assert/strict'
import merchant from '../apps/demo/merchant.mjs'
import {demo,terms,validate} from '../apps/worker/cloudflare/pilot.mjs'
const env={OPERATOR:'a'.repeat(64),MERCHANT:'b'.repeat(64),CREDENTIAL:'c'.repeat(64),PAYER:'payer',WALLET:'wallet',PAYEE:'merchant'}
test('demo discovery is public, rejects variants, and keeps credentials private',async()=>{
 const get=path=>merchant.fetch(new Request(demo.origin+path),env)
 assert.equal((await get('/')).status,200)
 assert.equal((await get('/agent-pass?free')).status,404)
 const r=await get('/agent-pass')
 assert.equal(r.status,402)
 assert.match(r.headers.get('cache-control'),/no-store/)
 const body=await r.text()
 assert.equal(JSON.parse(body).amount,'125')
 assert.ok(!body.includes(env.CREDENTIAL))
})
test('the demo cannot reuse a local offer or substitute the origin',()=>{
 const q=terms(env,env.PAYER,'1'.repeat(64),'2'.repeat(64),demo)
 validate(q,env)
 assert.throws(()=>validate({...q,requestHash:terms(env,env.PAYER,q.purchaseId,q.deliveryHash).requestHash},env))
})
