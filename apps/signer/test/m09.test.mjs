import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { balances, initialize, inspect, preview } from '../m09.mjs'

function setup(t,role) {
  const base = mkdtempSync(join(tmpdir(),'m09-'))
  t.after(() => rmSync(base,{recursive:true,force:true}))
  const plan = initialize(base,role)
  const dir = join(base,'m09')
  return {base,dir,plan,save:() => writeFileSync(join(dir,'plan.json'),JSON.stringify(plan))}
}

test('local testnet keys are distinct, private and never replaced',t => {
  const {base,dir,plan} = setup(t)
  assert.deepEqual(inspect(base),plan)
  assert.throws(() => initialize(base),{code:'EEXIST'})
  assert.equal(new Set(Object.values(plan.addresses).filter(Boolean)).size,5)
  for (const name of readdirSync(dir).filter(n => n.endsWith('.key')))
    assert.ok(!JSON.stringify(plan).includes(readFileSync(join(dir,name),'utf8').trim()))
  const file = join(dir,'payer.key')
  chmodSync(file,0o644)
  assert.throws(() => inspect(base),/UNSAFE_STORAGE/)
  unlinkSync(file)
  assert.throws(() => inspect(base),{code:'ENOENT'})
  assert.throws(() => initialize(base),{code:'EEXIST'})
})

test('external custody stays separate and rejects reused or fixture addresses',t => {
  const {base,plan,save} = setup(t)
  const other = setup(t,'byos')
  assert.deepEqual(readdirSync(other.dir).sort(),['byos-journal.key','byos.key','plan.json'])
  plan.addresses.byos = other.plan.addresses.byos
  save()
  assert.deepEqual(inspect(base),plan)
  for (const value of [plan.addresses.byos,'STC5KHM41H6WHAST7MWWDD807YSPRQKJ68T330BQ','SP000000000000000000002Q6VF78']) {
    plan.addresses.guardian = value
    save()
    assert.throws(() => inspect(base),/INVALID_OR_REUSED_ADDRESS/)
  }
})

test('four runs share a merchant cap, preview never enables spending',async t => {
  const {plan} = setup(t)
  assert.equal(preview(plan).simulation.feesMicroSTX,'0')
  for (const fee of ['0','-1','01','1.5','5000000000000000000'])
    assert.throws(() => preview(plan,'125',fee),/INVALID_BUDGET/)
  const report = preview(plan,'125','10000')
  const s = report.simulation
  assert.equal(report.effectiveMicroSTX,'0')
  assert.equal(s.payerSats,'500')
  assert.equal(s.feesMicroSTX,'40000')
  assert.equal(s.payments.length,4)
  assert.ok(s.routes.every(route => !route.enabled))
  assert.deepEqual(s.limits.map(x => x.daily),['40000','20000','20000','20000'])
  const state = await balances(plan,s,{
    payer:async () => ({nonce:0n,busy:false,available:125n}),
    sponsor:async () => ({nonce:1n,busy:true,available:21000n})
  })
  assert.equal(state.payer.shortfall,'375')
  assert.equal(state.managed.shortfall,'0')
  assert.equal(state.managed.busy,true)
  assert.equal(state.byos,undefined)
})

import { validateFunds } from '../standard.mjs'

test('Standard rehearsal checks each balance, both nonce queues and the fee ceiling',() => {
  const payer={available:125n,busy:false}, sponsor={available:10000n,busy:false}
  assert.doesNotThrow(()=>validateFunds(payer,sponsor,10000n))
  assert.throws(()=>validateFunds({...payer,available:124n},sponsor,417n),/PAYER_INSUFFICIENT_SBTC/)
  assert.throws(()=>validateFunds(payer,{...sponsor,available:416n},417n),/SPONSOR_INSUFFICIENT_STX/)
  for (const fee of [0n,10001n]) assert.throws(()=>validateFunds(payer,sponsor,fee),/FEE_OUT_OF_RANGE/)
  assert.throws(()=>validateFunds({...payer,busy:true},sponsor,417n),/NONCE_CONFLICT/)
  assert.throws(()=>validateFunds(payer,{...sponsor,busy:true},417n),/NONCE_CONFLICT/)
})
