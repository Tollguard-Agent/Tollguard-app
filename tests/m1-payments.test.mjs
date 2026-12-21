import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
test('M14.10 · reconcile pilot and sandbox payments with the public evidence index',async()=>{
  await import('../scripts/m1-payments.mjs')
  const {operatorTrace:trace,buyerReport:report,feeMicroSTX}=JSON.parse(
    readFileSync(new URL('../evidence/m14/lucas-0.1.2.json',import.meta.url),'utf8'))
  assert.equal(trace.state,'spent')
  assert.equal(trace.error,null)
  assert.equal(feeMicroSTX,'946')
  assert.equal(report.delivery.http,200)
  assert.ok(report.status.observed>=report.status.required && report.status.required===2)
  assert.equal(report.status.delivery,'served')
  assert.equal(report.localReplay.httpRequests,0)
  assert.equal(report.serverReplay.http,409)
  assert.equal(report.serverReplay.resourceReturned,false)
})
