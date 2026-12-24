import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../apps/sandbox/worker.mjs'
import {paymentHeaders} from '../packages/sdk/dist/index.js'
import policy from '../infra/sandbox/public.json' with {type:'json'}

const credential='a'.repeat(64)
const browser='text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
function sandbox(mode){
  const calls=[]
  const env={CREDENTIAL:credential,IP_KEY:'b'.repeat(64),...(mode?{MODE:mode}:{}),API:{async fetch(url){
    calls.push(url)
    return Response.json({...policy,quoteOnly:true,accepting:false})
  }}}
  const get=(path,headers={},init={})=>worker.fetch(new Request(policy.origin+path,
    {...init,headers:{'cf-connecting-ip':'192.0.2.2',...headers}}),env)
  return {calls,get}
}
const snapshot=async r=>({status:r.status,headers:[...r.headers].sort(),body:await r.text()})

test('M14 · a browser opening the sandbox root reads a static English page without a backend call',async()=>{
  for(const mode of [undefined,'cloud']){
    const {calls,get}=sandbox(mode)
    const r=await get('/',{accept:browser})
    assert.equal(r.status,200)
    assert.equal(r.headers.get('content-type'),'text/html; charset=utf-8')
    assert.equal(r.headers.get('cache-control'),'private, no-store')
    assert.match(r.headers.get('vary'),/(^|, )Accept(,|$)/)
    assert.equal(r.headers.get('content-security-policy'),
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
    assert.equal(r.headers.get('x-content-type-options'),'nosniff')
    assert.equal(r.headers.get('referrer-policy'),'no-referrer')
    assert.equal(r.headers.get('set-cookie'),null)
    assert.match((await get('/',{accept:'TEXT/HTML,*/*;q=0.8'})).headers.get('content-type'),/^text\/html/)
    const body=await r.text()
    assert.match(body,/^<!doctype html><html lang="en">/)
    assert.doesNotMatch(body,/<script|\b20\d\d-\d\d-\d\d\b/)
    for(const secret of [credential,policy.operatorId,policy.merchantId])assert.ok(!body.includes(secret))
    const visible=body.replace(/<style>[\s\S]*?<\/style>/,' ').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ')
    for(const fact of ['/v1/sandbox','/agent-pass',policy.network,policy.amountSats+' sats','@tollguard-stacks/sdk'])
      assert.ok(visible.includes(fact),fact)
    assert.equal(calls.length,0)
  }
})

test('M14 · the paused sandbox root keeps the v0.1.3 JSON policy response and headers',async()=>{
  const {calls,get}=sandbox()
  const r=await get('/')
  assert.equal(r.status,200)
  assert.match(r.headers.get('content-type'),/^application\/json/)
  assert.equal(r.headers.get('tollguard-quote-only'),'true')
  assert.equal(r.headers.get('cache-control'),'private, no-store')
  assert.equal(r.headers.get('vary'),paymentHeaders().Vary)
  assert.deepEqual(await r.json(),{...policy,quoteOnly:true,accepting:false})
  assert.equal(calls.length,1)
  const joined=await worker.fetch(new Request(policy.origin+'/',{headers:[['cf-connecting-ip','192.0.2.2'],
    ['accept','application/json'],['accept','text/html']]}),{CREDENTIAL:credential,IP_KEY:'b'.repeat(64),
    API:{fetch:async()=>Response.json({...policy,quoteOnly:true,accepting:false})}})
  assert.match(joined.headers.get('content-type'),/^application\/json/)
})

// Compares each request with the same request minus its Accept header. With the pinned response above,
// this keeps every non-browser response identical to v0.1.3 (tests/sandbox-worker.test.mjs covers the rest).
test('M14 · agents, curl and payment requests keep the JSON sandbox responses',async()=>{
  const cases=[
    [{},{accept:'*/*'}],
    [{},{accept:'application/json'}],
    [{},{accept:'application/json, text/html;q=0.5'}],
    [{'tollguard-operation':'quote'},{accept:browser}],
    [{'tollguard-operation':'pay'},{accept:browser}],
    [{'tollguard-resume':'1'},{accept:browser}],
    [{'tollguard-payer':'payer'},{accept:browser}],
    [{'payment-signature':'signed'},{accept:browser}],
  ]
  for(const mode of [undefined,'cloud'])for(const path of ['/','/v1/sandbox'])for(const [headers,accept] of cases){
    const {get}=sandbox(mode)
    const expected=await snapshot(await get(path,headers))
    const actual=await snapshot(await get(path,{...headers,...accept}))
    const label=(mode??'paused')+' '+path+' '+JSON.stringify({...headers,...accept})
    assert.deepEqual(actual,expected,label)
    assert.match(Object.fromEntries(actual.headers)['content-type'],/^application\/json/,label)
  }
  const {get}=sandbox()
  const live=await get('/v1/sandbox',{accept:browser})
  assert.match(live.headers.get('content-type'),/^application\/json/)
  assert.equal((await live.json()).network,policy.network)
})

test('M14 · the browser page never bypasses the origin, query and method checks',async()=>{
  const {calls,get}=sandbox()
  for(const [path,init,status] of [['/?ref=1',{},404],['/',{method:'POST'},405],['/internal',{},404]]){
    const r=await get(path,{accept:browser},init)
    assert.equal(r.status,status,path)
    assert.match(r.headers.get('content-type'),/^application\/json/,path)
  }
  const other=await worker.fetch(new Request('https://other.example/',{headers:{accept:browser}}),{})
  assert.equal(other.status,404)
  assert.equal(calls.length,0)
})
