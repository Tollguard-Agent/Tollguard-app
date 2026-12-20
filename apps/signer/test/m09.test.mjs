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

import { budget,render } from '../prepare-g1.mjs'

test('G1 pilot binds its own operator, independent addresses and the Clarity 7 V1 adaptation',t=>{
  const {plan}=setup(t)
  assert.throws(()=>render(plan))
  for (const role of ['council1','council2','council3','guardian'])
    plan.addresses[role]=setup(t,role).plan.addresses[role]
  const [guard,v1]=render(plan)
  assert.ok(guard.includes(plan.operatorId))
  for (const role of ['deployer','council1','council2','council3','guardian'])
    assert.ok(guard.includes(plan.addresses[role]))
  assert.equal(v1,readFileSync('contracts/contracts/settlement-v1.clar','utf8').replace('(as-contract tx-sender)','current-contract'))
  plan.addresses.guardian=plan.addresses.council3
  assert.throws(()=>render(plan))
})

test('publication caps apply even if the total fits and never enable broadcast',()=>{
  const ok=budget([300000n,300000n],600000n)
  assert.equal(ok.withinLimits,true)
  assert.equal(ok.broadcast,false)
  assert.equal(budget([300001n,100000n],600000n).withinLimits,false)
  assert.equal(budget([201201n,200240n],0n).fundedForEstimate,false)
  assert.throws(()=>budget([0n,200240n],0n))
})

import {spawnSync} from 'node:child_process'
import {Cl} from '@stacks/transactions'
import {candidates,simulate} from '../prepare-g1.mjs'
import {checkStep,scheduleArgs,validateCost,readGuard,voteLimit,scheduleQuote,quoteVote} from '../deploy-testnet.mjs'

test('M09.2 · reproduce both candidates from public files, reject identity drift',()=>{
  const {plan,manifest,bodies,writer}=candidates()
  assert.equal(simulate(plan,bodies),15)
  assert.equal(manifest.contracts[1].id,writer.contract)
  assert.ok(bodies[1].includes('tx-sponsor?'))
  assert.ok(bodies[0].includes('chain-id u2147483648'))
  assert.throws(()=>candidates({...plan,issuerKeyId:'01'.repeat(32)}))
  assert.throws(()=>candidates({...plan,addresses:{...plan.addresses,guardian:plan.addresses.council1}}))
})

test('M09.2 · deployment sequence, voting windows, spend and nonce gates',()=>{
  checkStep('g1',[0,0])
  checkStep('v1',[2,0])
  checkStep('strict',[4,2])
  assert.throws(()=>checkStep('g1',[1,0]))
  assert.throws(()=>checkStep('v1',[1,0]))
  assert.throws(()=>checkStep('v1',[2,1]))
  assert.throws(()=>checkStep('strict',[3,1]))
  const {writer}=candidates()
  assert.throws(()=>scheduleArgs(writer,111,200,100))
  assert.throws(()=>scheduleArgs(writer,112,136,100))
  assert.equal(scheduleArgs(writer,112,200,100).length,6)
  const wallet={busy:false,available:300000n}
  validateCost(300000n,300000n,wallet)
  assert.throws(()=>validateCost(300001n,300000n,wallet),/FEE_LIMIT/)
  assert.throws(()=>validateCost(1n,0n,wallet),/FEE_LIMIT/)
  assert.throws(()=>validateCost(10n,20n,{...wallet,busy:true}),/WALLET_NOT_READY/)
  assert.throws(()=>validateCost(10n,20n,{...wallet,available:9n}),/WALLET_NOT_READY/)
})

test('M09.2 · public guard reads use the exact contract and serialize Clarity arguments',async()=>{
  const {writer,manifest}=candidates()
  const result=await readGuard(writer,manifest.deployer,'get-writer',[Cl.principal(writer.contract),Cl.uint(1)],
    async (url,opts)=>{
      assert.equal(url,'https://api.testnet.hiro.so/v2/contracts/call-read/'+manifest.deployer+'/replay-guard/get-writer')
      assert.equal(opts.redirect,'error')
      assert.equal(JSON.parse(opts.body).arguments[1],'0x'+Cl.serialize(Cl.uint(1)))
      return Response.json({okay:true,result:'0x09'})
    })
  assert.equal(result.type,'none')
})

test('M09.2 · publication and Strict purchase commands fail closed before loading wallets',()=>{
  for (const [script,cmd,reason] of [
    ['deploy-testnet','g1','DEPLOY_DISABLED'],['deploy-testnet','vote2','DEPLOY_DISABLED'],
    ['standard-payment','strict-send-125','BROADCAST_DISABLED']]) {
    const child=spawnSync(process.execPath,['apps/signer/'+script+'.mjs',cmd],{env:{},encoding:'utf8'})
    assert.equal(child.status,1)
    assert.ok(child.stderr.includes(reason),child.stderr)
  }
})

import {submitOnce} from '../deploy-testnet.mjs'
import {makeUnsignedContractCall,makeUnsignedContractDeploy,privateKeyToPublic,randomPrivateKey,deserializeTransaction} from '@stacks/transactions'

test('M09.2 · a lost publish response leaves a durable txId and forbids a second transmission',async t=>{
  const {dir}=setup(t)
  const key=randomPrivateKey()
  const {bodies,manifestHash}=candidates()
  const unsigned=(clarityVersion)=>makeUnsignedContractDeploy({publicKey:privateKeyToPublic(key),network:'testnet',
    contractName:'replay-guard',codeBody:bodies[0],clarityVersion,fee:0n,nonce:4n})
  await assert.rejects(submitOnce({step:'g1',tx:await unsigned(3)}),/VERSIONED_DEPLOY_DISABLED/)
  let transmissions=0
  const attempt=async()=>submitOnce({step:'g1',pin:manifestHash,args:[],tx:await unsigned(),key,
    wallet:{nonce:4n},fee:12345n,journal:dir,report:()=>{},chain:{async broadcast(bytes){
      transmissions++
      const tx=deserializeTransaction(bytes)
      tx.verifyOrigin()
      assert.equal(tx.auth.spendingCondition.fee,12345n)
      const recorded=JSON.parse(readFileSync(join(dir,'g1-c7.json'),'utf8'))
      assert.equal(recorded.txId,tx.txid())
      assert.equal(recorded.pin,manifestHash)
      throw Error('LOST_RESPONSE')
    }}})
  await assert.rejects(attempt(),/LOST_RESPONSE/)
  await assert.rejects(attempt(),{code:'EEXIST'})
  assert.equal(transmissions,1)
})

test('G1 · schedule votes cannot use the pause and resume reserve',()=>{
  const plan=budget([300000n,300000n],600000n)
  assert.equal(plan.administrationMicroSTX,'100000')
  assert.equal(plan.emergencyReserveMicroSTX,'60000')
  assert.equal(plan.scheduleLimitMicroSTX,'40000')
  assert.equal(voteLimit(plan.scheduleLimitMicroSTX),20000n)
  assert.equal(voteLimit('39999'),19999n)
  for (const cap of [undefined,'0','1','-1','1e4','40001','100000']) assert.throws(()=>voteLimit(cap))
})

test('G1 · a missing schedule estimate never passes the per-vote budget check',()=>{
  const quote=fee=>scheduleQuote(200,{estimations:[{}, {fee}]})
  assert.equal(quote(20000).withinLimit,true)
  assert.equal(quote(20001).withinLimit,false)
  assert.equal(scheduleQuote(400,{reason:'NoEstimateAvailable'}).withinLimit,false)
  assert.throws(()=>quote(0))
  assert.throws(()=>scheduleQuote(503,{}))
})

test('G1 · only NoEstimateAvailable permits a per-byte vote fee, still capped',async()=>{
  const {writer,manifest}=candidates()
  const tx=await makeUnsignedContractCall({network:'testnet',publicKey:privateKeyToPublic(randomPrivateKey()),
    nonce:0n,fee:0n,contractAddress:manifest.deployer,contractName:'replay-guard',functionName:'schedule',
    functionArgs:scheduleArgs(writer,200,1200,100),validateWithAbi:false})
  const missing=()=>Response.json({reason:'NoEstimateAvailable'},{status:400})
  const rate=n=>url=>url.endsWith('/transaction')?missing():new Response(String(n))
  const result=await quoteVote(tx,rate(2))
  assert.equal(result.estimatedEachMicroSTX,2*tx.serializeBytes().length)
  assert.equal(result.withinLimit,true)
  assert.equal((await quoteVote(tx,rate(100))).withinLimit,false)
  await assert.rejects(quoteVote(tx,rate(0)))
  await assert.rejects(quoteVote(tx,async()=>Response.json({reason:'NoEstimateAvailable'},{status:503})))
  const high=await quoteVote(tx,async()=>Response.json({estimations:[{},{fee:20001}]}))
  assert.equal(high.source,'transaction')
  assert.equal(high.withinLimit,false)
})

import {budgetSnapshot} from '../strict-pilot.mjs'
test('Strict rehearsal · the tightest daily budget applies, including existing holds',()=>{
  assert.equal(budgetSnapshot(['6562','9705','6562'],10000).remainingMicroSTX,295)
  assert.equal(budgetSnapshot(['0','0','10001'],10000).remainingMicroSTX,0)
  assert.equal(budgetSnapshot(['0','0','0'],10000).remainingMicroSTX,10000)
  assert.throws(()=>budgetSnapshot(['0','0',''],10000))
})

test('Strict rehearsal · refuses a broadcasting environment before reading keys',()=>{
  const child=spawnSync(process.execPath,['apps/signer/standard-payment.mjs','strict-rehearse'],{
    env:{TOLLGUARD_ENABLE_TESTNET_BROADCAST:'yes'},encoding:'utf8'})
  assert.equal(child.status,1)
  assert.match(child.stderr,/INVALID_REHEARSAL/)
})

test('Strict · a temporary merchant ceiling preserves the other daily limits',()=>{
  assert.equal(budgetSnapshot(['6562','9705','6562'],10000,50000).remainingMicroSTX,3438)
  assert.equal(budgetSnapshot(['0','0','0'],10000,50000).remainingMicroSTX,10000)
  assert.equal(budgetSnapshot(['0','49999','0'],10000,50000).remainingMicroSTX,1)
  assert.equal(budgetSnapshot(['0','0','9999'],10000,50000).remainingMicroSTX,1)
  assert.throws(()=>budgetSnapshot(['0','0','0'],10000,NaN))
})
