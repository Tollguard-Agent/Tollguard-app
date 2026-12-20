import {test} from 'node:test'
import assert from 'node:assert/strict'
import observer from '../apps/worker/cloudflare/observer.mjs'
import sponsor from '../apps/worker/cloudflare/sponsor.mjs'

test('private workers expose no HTTP entry point and reject missing bindings',async()=>{
  for(const service of [observer,sponsor]){
    assert.equal(service.fetch,undefined)
    await assert.rejects(service.scheduled({},{}),/MISSING_/)
  }
})

test('idle observer does not query the network',async()=>{
  await observer.scheduled({},{OBSERVATIONS:{due:async()=>[]}})
})

test('recovery only claims a specific job in reconciliation mode',async()=>{
  const id='b'.repeat(64)
  let claim
  await sponsor.scheduled({},{
    VAULT_KEY:'1'.repeat(64),OPERATOR_ID:'a'.repeat(64),MODE:'managed',
    SPONSOR:'ST'+'A'.repeat(38),AUTHORITY:{},
    JOBS:{nextRecovery:async()=>id,claim:async(...args)=>{claim=args}}
  })
  assert.deepEqual(claim,[id,true])
})
