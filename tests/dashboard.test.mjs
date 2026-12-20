import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { dashboard } from '../apps/dashboard/server.mjs'

test('M11 · only an explicit same-origin POST may inspect the agent-bound purchase',async t=>{
  let calls=0
  const server=dashboard(async()=>{
    if(calls++) throw Error('private credentials')
    return {payId:'b'.repeat(64),delivery:'served',secret:'hidden',headers:{authorization:'hidden'}}
  }).listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  const inspect=(headers,path='/inspect')=>fetch(origin+path,{method:'POST',headers})
  const headers={origin,'x-tollguard-dashboard':'1'}
  assert.equal((await fetch(origin+'/inspect')).status,404)
  assert.equal((await inspect({origin})).status,403)
  assert.equal((await inspect({...headers,origin:'https://other.example'})).status,403)
  assert.equal((await inspect(headers,'/inspect?payId=other')).status,404)
  assert.equal(calls,0)
  const r=await inspect(headers)
  assert.equal(r.headers.get('cache-control'),'private, no-store')
  assert.equal(r.headers.get('access-control-allow-origin'),null)
  assert.deepEqual(await r.json(),{payId:'b'.repeat(64),delivery:'served'})
  assert.deepEqual(await (await inspect(headers)).json(),{error:'STATUS_UNAVAILABLE'})
})
