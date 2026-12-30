import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const buyerRecord=name=>JSON.parse(readFileSync(new URL(`../evidence/m14/${name}.json`,import.meta.url),'utf8'))
function assertSingleDelivery(d){
  assert.equal(d.lowCapRehearsal.code,'LIMIT_EXCEEDED')
  assert.equal(d.lowCapRehearsal.signatures,0)
  assert.equal(d.balancesAfter.stxMicro,d.balancesBefore.stxMicro)
  assert.equal(BigInt(d.balancesBefore.sbtcSats)-BigInt(d.balancesAfter.sbtcSats),BigInt(d.amountSats))
  assert.equal(d.deliveryCheck.status,200)
  assert.equal(d.deliveryCheck.finalDelivery,'served')
  assert.equal(d.deliveryCheck.passIdPreview,undefined)
  assert.equal(d.secondAttemptSdk.code,'ALREADY_DELIVERED')
  assert.equal(d.secondAttemptSdk.httpRequests,0)
  assert.equal(d.secondAttemptServer.status,409)
  assert.equal(d.secondAttemptServer.errorCode,'PAYMENT_REPLAY')
  assert.equal(d.secondAttemptServer.deliveredAgain,false)
}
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
test('M1 · first team purchase with 0.1.3 is charged and delivered once',()=>{
  const d=buyerRecord('lucas-0.1.3-2026-12-21')
  assert.equal(d.sdkVersions['@tollguard-stacks/sdk'],'0.1.3')
  assert.equal(d.deliveryCheck.finalSettlement,'confirmed')
  assertSingleDelivery(d)
})
test('M1 · team purchase with 0.1.3 records each confirmation and a single delivery',()=>{
  const d=buyerRecord('lucas-0.1.3')
  const steps=d.inspectTimeline.map(s=>`${s.settlement} ${s.observed}/${s.required}`)
  assert.deepEqual(steps.filter((s,i)=>s!==steps[i-1]),['pending 0/2','submitted 0/2','included 1/2','confirmed 2/2'])
  assert.ok(d.inspectTimeline.every(s=>s.payId===d.payId && s.delivery==='ungranted' && s.incident===false))
  assert.ok(d.inspectTimeline.every(s=>s.txId===(s.settlement==='pending'?null:d.txId)))
  assert.equal(d.anonymous402.status,402)
  assert.equal(d.walletSignaturesInRealRun,1)
  assertSingleDelivery(d)
})
