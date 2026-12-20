// Testnet rehearsal only. No signatures or broadcast endpoint.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {hash} from 'node:crypto'
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {stripVTControlCharacters} from 'node:util'
import {validateStacksAddress,getAddressFromPrivateKey,makeUnsignedContractDeploy,privateKeyToPublic} from '@stacks/transactions'
import {testnet} from '@tollguard-stacks/protocol'
import {testnetNode} from '@tollguard/sponsorship'
import {check,inspect,read,root} from './m09.mjs'

const source=name=>readFileSync('contracts/'+name,'utf8')
const sha=body=>hash('sha256',body)
const sim=JSON.parse(source('simnet.json'))
const roles=['council1','council2','council3','guardian']
const names=['replay-guard','settlement-v1']

export function pilot() {
  const plan=inspect(root)
  const custody=join(root,'pilot-g1')
  check(custody,true)
  for (const role of roles) {
    check(join(custody,role),true)
    const dir=join(custody,role,'m09')
    check(dir,true)
    assert.equal(getAddressFromPrivateKey(read(dir,role+'.key'),'testnet'),plan.addresses[role])
  }
  return plan
}

export function render({addresses:a,operatorId}) {
  const template=source('contracts/replay-guard.clar')
  const writer=source('contracts/settlement-v1.clar')
  assert.equal(sha(template),sim.guardSha256)
  assert.equal(sha(writer),sim.writers[0].sha256)
  assert.equal(sim.token,testnet.token)
  assert.match(operatorId,/^[a-f0-9]{64}$/)
  assert.notEqual(operatorId,sim.operator)
  const principals=[a.deployer,...roles.map(r=>a[r])]
  assert.equal(new Set(principals).size,5)
  for (const address of principals) {
    assert.match(address,/^ST[0-9A-HJKMNP-TV-Z]{26,39}$/)
    assert.ok(validateStacksAddress(address) && !template.includes(address))
  }
  const header=`;; Testnet pilot G1. Separate local keys under one OS user.
(define-constant expected-deployer
  (unwrap-panic (if (and (is-eq chain-id u2147483648) (is-eq tx-sender '${a.deployer})) (some tx-sender) none)))
(define-constant domain-id 0x${operatorId})
(define-constant council (list
  '${a.council1}
  '${a.council2}
  '${a.council3}))
(define-constant guardian '${a.guardian})
`
  const start=template.indexOf('(define-constant denied ')
  assert.ok(start>0)
  // Clarity 7 exposes the contract principal directly.
  return [header+template.slice(start),writer].map(body=>{
    assert.equal(body.split('(as-contract tx-sender)').length,2)
    return body.replace('(as-contract tx-sender)','current-contract')
  })
}

export function simulate(plan,bodies) {
  const temp=mkdtempSync(join(tmpdir(),'g1-'))
  const a=plan.addresses
  try {
    for (const dir of ['settings','contracts','fixtures','deployments']) mkdirSync(join(temp,dir))
    for (const f of ['settings/Devnet.toml','fixtures/sbtc-token.clar'])
      copyFileSync('contracts/'+f,join(temp,f))
    assert.equal(sha(source('fixtures/sbtc-token.clar')),sim.tokenFixtureSha256)
    const deploy=source('deployments/default.simnet-plan.yaml')
      .replaceAll(sim.guard.split('.')[0],a.deployer)
      .replace(/        - emulated-contract-publish:\n            contract-name: settlement-v2[\s\S]*?      epoch:/,'      epoch:')
      .replaceAll('clarity-version: 3','clarity-version: 7')
      .replace('epoch: "3.1"','epoch: "4.1"')
    writeFileSync(join(temp,'deployments/default.simnet-plan.yaml'),deploy)
    writeFileSync(join(temp,'Clarinet.toml'),source('Clarinet.toml').split('[contracts.settlement-v2]')[0]
      .replaceAll('clarity_version = 3','clarity_version = 7').replaceAll('epoch = 3.1','epoch = 4.1'))
    names.forEach((n,i)=>writeFileSync(join(temp,'contracts',n+'.clar'),bodies[i]))
    const run=(cmd,input)=>stripVTControlCharacters(execFileSync('clarinet',[cmd,'-d'],{env:{...process.env,TERM:'dumb'},cwd:temp,input,encoding:'utf8'}))
    assert.match(execFileSync('clarinet',['--version'],{encoding:'utf8'}),/^clarinet 4\.3\.0\b/,'Use Clarinet 4.3.0')
    run('check')
    const args="'"+a.deployer+'.settlement-v1 u1 0x'+plan.issuerKeyId+' u60 u200'
    const schedule='schedule u0 '+args
    const commands=[],checks=[]
    function call(who,fn,expected) {
      commands.push('::set_tx_sender '+who)
      checks.push([commands.length,expected])
      commands.push("(contract-call? '"+a.deployer+'.replay-guard '+fn+')')
    }
    call(a.deployer,schedule,'(err u403)')
    call(a.guardian,schedule,'(err u403)')
    call(a.council1,schedule,'(ok false)')
    call(a.council1,schedule,'(err u403)')
    call(a.council2,schedule,'(ok true)')
    const verify='check-writer '+args.split(' u60')[0]+' u150'
    call(a.deployer,verify,'(err u410)')
    commands.push('::advance_stacks_chain_tip 70')
    call(a.deployer,verify,'(ok true)')
    call(a.council1,'pause','(err u403)')
    call(a.guardian,'pause','(ok true)')
    call(a.deployer,verify,'(err u423)')
    call(a.council1,"seal u2 '"+a.deployer+'.replay-guard','(err u400)')
    call(a.guardian,'resume u2','(err u403)')
    call(a.council2,'resume u2','(ok false)')
    call(a.council3,'resume u2','(ok true)')
    call(a.deployer,verify,'(ok true)')
    const out=run('console',commands.join('\n')+'\n').split('>> ').slice(1)
    for (const [i,expected] of checks) assert.ok(out[i]?.includes(expected),commands[i]+' '+out[i]?.slice(-180))
    return checks.length
  } finally { rmSync(temp,{recursive:true,force:true}) }
}

// Two schedule votes, plus a separate pause and two resume votes.
export const adminPerCall=20000n
export const scheduleTotal=2n*adminPerCall
const emergencyReserve=3n*adminPerCall

export function budget(fees,balance) {
  const perContract=300000n, limit=600000n
  assert.equal(fees.length,2)
  for (const value of fees) assert.ok(typeof value==='bigint' && value>0n)
  assert.ok(typeof balance==='bigint' && balance>=0n)
  const total=fees[0]+fees[1]
  return {perContractMicroSTX:String(perContract),limitMicroSTX:String(limit),
    estimatedTotalMicroSTX:String(total),withinLimits:total<=limit && fees.every(f=>f<=perContract),
    balanceMicroSTX:String(balance),fundedForEstimate:balance>=total,
    administrationMicroSTX:String(scheduleTotal+emergencyReserve),
    scheduleLimitMicroSTX:String(scheduleTotal),emergencyReserveMicroSTX:String(emergencyReserve),broadcast:false}
}

async function estimate(a,bodies) {
  const base='https://api.testnet.hiro.so'
  execFileSync(process.execPath,['packages/protocol/test/testnet.mjs'],{stdio:'inherit'})
  const node=testnetNode(base,false)
  const wallet=await node.sponsor(a.deployer)
  assert.equal(wallet.busy,false)
  const publicKey=privateKeyToPublic(read(join(root,'m09'),'deployer.key'))
  const fees=[]
  for (const [i,contractName] of names.entries()) {
    const r=await fetch(base+'/v2/contracts/source/'+a.deployer+'/'+contractName+'?proof=0',
      {redirect:'error',signal:AbortSignal.timeout(10000)})
    assert.equal(r.status,404)
    assert.match(await r.text(),/No contract source data found/)
    const tx=await makeUnsignedContractDeploy({publicKey,contractName,codeBody:bodies[i],
      network:'testnet',nonce:wallet.nonce+BigInt(i),fee:0n})
    assert.equal(tx.chainId,testnet.chainId)
    const fee=await node.estimate(tx.serialize())
    assert.ok(fee>0n)
    fees.push({contractName,bytes:tx.serializeBytes().length,estimatedMicroSTX:String(fee)})
  }
  const status=budget(fees.map(f=>BigInt(f.estimatedMicroSTX)),wallet.available)
  return {utc:new Date().toISOString(),nextNonce:String(wallet.nonce),fees,...status}
}

export function candidates(local) {
  const raw=source('testnet/manifest.json')
  const m=JSON.parse(raw)
  assert.equal(m.network,'testnet')
  assert.equal(m.clarity,7)
  assert.equal(m.epoch,'4.1')
  assert.equal(m.payload,'unversioned')
  assert.equal(m.threshold,2)
  assert.equal(m.council.length,3)
  assert.equal(m.contracts.length,2)
  assert.match(m.issuerKeyId,/^[0-9a-f]{64}$/)
  const a={deployer:m.deployer,guardian:m.guardian,council1:m.council[0],council2:m.council[1],council3:m.council[2]}
  const plan={addresses:a,operatorId:m.operatorId,issuerKeyId:m.issuerKeyId}
  if (local) {
    for (const role of ['deployer',...roles]) assert.equal(local.addresses[role],a[role])
    assert.equal(local.operatorId,m.operatorId)
    assert.equal(local.issuerKeyId,m.issuerKeyId)
  }
  const bodies=render(plan)
  names.forEach((name,i)=>{
    assert.equal(m.contracts[i].id,m.deployer+'.'+name)
    assert.equal(sha(bodies[i]),m.contracts[i].sha256)
    assert.ok(Buffer.from(bodies[i]).equals(readFileSync('contracts/testnet/'+name+'.clar')),'CANDIDATE_MISMATCH')
  })
  const writer={contract:m.contracts[1].id,guard:m.contracts[0].id,version:1,generation:1,issuerKeyId:m.issuerKeyId}
  return {manifest:m,manifestHash:sha(raw),plan,bodies,writer}
}

if (import.meta.main) {
  const online=process.argv[2]==='--estimate'
  assert.equal(process.argv.length,online?3:2)
  const {plan,bodies,manifest,manifestHash}=candidates(online?pilot():undefined)
  assert.equal(simulate(plan,bodies),manifest.simnetChecks)
  console.log(JSON.stringify({manifestHash,...manifest}))
  if (online) {
    const quote=await estimate(plan.addresses,bodies)
    console.log(JSON.stringify(quote))
    assert.ok(quote.withinLimits,'DEPLOYMENT_BUDGET_EXCEEDED')
  }
}
