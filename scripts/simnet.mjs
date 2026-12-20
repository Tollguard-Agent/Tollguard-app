import { execFileSync } from 'node:child_process'
import { stripVTControlCharacters } from 'node:util'
import { readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync,copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hash } from 'node:crypto'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { commitment,quoteTuple,testnet,unsignedPayment,verifyPaymentBytes } from '../packages/protocol/dist/index.js'
import { quote } from '../packages/protocol/test/fixture.mjs'
const { Cl,privateKeyToPublic,signMessageHashRsv,TransactionSigner,sponsorTransaction,
  getAddressFromPrivateKey,PostConditionMode }=createRequire(new URL('../packages/protocol/package.json',import.meta.url))('@stacks/transactions')
const deployer='STC5KHM41H6WHAST7MWWDD807YSPRQKJ68T330BQ'
const localKey=label=>hash('sha256','public-simnet-only-'+label)+'01'
const payer=getAddressFromPrivateKey(localKey('payer'),'testnet')
const sponsor=getAddressFromPrivateKey(localKey('sponsor'),'testnet')
const [alice,bob,carol,guardian,payee]=[
  'ST1THWXQ8368SDN2MJGE4BMDKMCHZ2GSVTSQDA7QF','ST3AZN3BSQYJ5VWMNG92N88Z4G9498VYSHDZD9EK',
  'ST1YXCNCJT2NJZR6G4NYNE6NZ0CPDKPWKVJDRPKTJ','ST322WZQS5ZDP0EQR8K869YNDJQDSQKFX7QYZET3K',
  'ST1ZXN77G430PSB7N5747V3F8KFY71E69SC5BTB31']
const principal=name=>name==='sbtc-token'?"'"+testnet.token:"'"+deployer+'.'+name
const g1='replay-guard',g2='successor',v1='settlement-v1',v2='settlement-v2'
const source=name=>readFileSync('contracts/contracts/'+name+'.clar','utf8')
const fixture=name=>readFileSync('contracts/fixtures/'+name+'.clar','utf8')
const token='sbtc-token'
const root=mkdtempSync(join(tmpdir(),'tg-sim-'))
process.on('exit',()=>rmSync(root,{recursive:true,force:true}))
mkdirSync(join(root,'settings'))
mkdirSync(join(root,'contracts'))
copyFileSync('contracts/settings/Devnet.toml',join(root,'settings/Devnet.toml'))
const guard=source(g1)
assert.equal(source(v1).replace('writer-version u1','writer-version u2'),source(v2))
// The on-disk Simnet plan publishes the test token at the exact profile principal.
const deployment=readFileSync('contracts/deployments/default.simnet-plan.yaml','utf8')
assert.ok(deployment.includes('network: simnet') && deployment.includes(testnet.token.split('.')[0]))
mkdirSync(join(root,'fixtures'))
mkdirSync(join(root,'deployments'))
copyFileSync('contracts/fixtures/sbtc-token.clar',join(root,'fixtures/sbtc-token.clar'))
const contracts={[g1]:guard}
let extra=''
function add(name,body) {
  contracts[name]=body
  extra+='        - emulated-contract-publish:\n            contract-name: '+name+
    '\n            emulated-sender: '+deployer+'\n            path: contracts/'+name+'.clar\n            clarity-version: 3\n'
}
add('history',fixture('history'))
const abi=source(v1).split('(define-public (settle')[1].split('  (let ((s ')[0]
add('forwarder',fixture('forwarder')+'\n(define-public (forward'+abi+
  '  (contract-call? .settlement-v1 settle q signature))')
// One historical hop only. All test injections live in the temporary project.
add(g2,guard.replace('(map-get? consumed key))',
  '(match (map-get? consumed key) entry (some entry) (contract-call? .replay-guard get-consumption key)))')
  .replace('(try! (check-writer contract-caller',fixture('predecessor')+'\n    (try! (check-writer contract-caller'))
for (const name of [v1,v2]) {
  const original=source(name)
  add('native-'+name,original)
  const simulated=original.replace('tx-sponsor?',"(some '"+sponsor+")")
  assert.notEqual(original,simulated)
  contracts[name]=simulated
  add('next-'+name,simulated.replaceAll('.replay-guard','.successor'))
}
let manifest=readFileSync('contracts/Clarinet.toml','utf8')
for (const [name,body] of Object.entries(contracts)) {
  writeFileSync(join(root,'contracts',name+'.clar'),body)
  if (!manifest.includes('[contracts.'+name+']'))
    manifest+='\n[contracts.'+name+']\npath = "contracts/'+name+'.clar"\nclarity_version = 3\nepoch = 3.1\n'
}
writeFileSync(join(root,'Clarinet.toml'),manifest)
writeFileSync(join(root,'deployments/default.simnet-plan.yaml'),deployment.replace('      epoch:',extra+'      epoch:'))
function run(input) {
  const output=stripVTControlCharacters(execFileSync('clarinet',['console','-d'],{env:{...process.env,TERM:'dumb'},cwd:root,
    input:input+'\n',encoding:'utf8',maxBuffer:16*1024*1024}))
  return output.split('>> ').slice(1).map(part=>part.trim())
}
execFileSync('clarinet',['check','-d'],{cwd:root,stdio:'inherit'})
const [start]=run('stacks-block-height')
const initial=Number(/^u(\d+)/.exec(start)[1])
console.log('Simnet Clarity 3 / epoch 3.1 · start',initial)
const secret=n=>localKey('issuer-'+n)
const issuer=n=>hash('sha256',Buffer.from(privateKeyToPublic(secret(n)),'hex'))
const key=n=>({operator:'01'.repeat(32),merchant:'02'.repeat(32),pay:hash('sha256','order-'+n)})
const K=n=>'{operator: 0x'+key(n).operator+', merchant: 0x'+key(n).merchant+', pay: 0x'+key(n).pay+'}'
let height=initial, sender, total=0
const commands=[], checks=[]
const ok='(ok true)', pending='(ok false)', err=n=>'(err u'+n+')'
const call=(contract,fn,args='')=>'(contract-call? '+principal(contract)+' '+fn+' '+args+')'
function check(label,who,expression,expected,cost=false) {
  if (sender!==who) {
    commands.push('::set_tx_sender '+who)
    sender=who
  }
  checks.push({label,index:commands.length,expected,cost,height})
  commands.push((cost?'::get_costs ':'')+expression)
}
function advance(n) {
  commands.push('::advance_stacks_chain_tip '+n)
  height+=n
  check('height',payer,'stacks-block-height','u'+height)
}
function approve(contract,fn,args,rev,label=fn) {
  const expression=call(contract,fn,'u'+rev+' '+args)
  check(label+' first vote',alice,expression,pending)
  check(label+' quorum',bob,expression,ok,true)
}
const startAt=initial+13,retirement=startAt+20
const limitPercent=5
const fingerprint=body=>hash('sha256',body)
const metadata={
  environment:'simnet',publicDeployment:false,chainId:testnet.chainId,clarity:3,epoch:'3.1',
  token:testnet.token,asset:testnet.asset,tokenFixtureSha256:fingerprint(fixture(token)),
  operator:key(1).operator,guard:deployer+'.'+g1,guardSha256:fingerprint(guard),
  administration:{council:[alice,bob,carol],threshold:2,guardian,delay:12,voteLifetime:24},
  activation:startAt,v1GenerationOneRetirement:retirement,
  writers:[v1,v2].map((name,i)=>({contract:deployer+'.'+name,version:i+1,
    sha256:fingerprint(source(name)),simulatedSha256:fingerprint(contracts[name]),entrypoint:'settle',
    generations:[1,2].map(generation=>({generation,issuer:issuer(generation)}))})),
  successorSimulation:{contract:deployer+'.'+g2,sha256:fingerprint(contracts[g2]),issuer:issuer(3)},
  simulatedSponsor:sponsor,costCeilingPercent:limitPercent,
}
const manifestPath='contracts/simnet.json'
if (process.argv.includes('--write-manifest'))
  writeFileSync(manifestPath,JSON.stringify(metadata,null,2)+'\n')
assert.deepEqual(JSON.parse(readFileSync(manifestPath,'utf8')),metadata,'Simnet manifest drift')
const schedule=(writer,gen,signer=1,a=startAt,r=retirement+80)=>
  principal(writer)+' u'+gen+' 0x'+issuer(signer)+' u'+a+' u'+r
function order(n,writer,gen=1,signer=1,expiry=retirement,changes={}) {
  const q={...quote('strict',writer.endsWith('v2')?'byos':'managed'),payId:key(n).pay,payer,payee,sponsor,
    settlement:{contract:deployer+'.'+writer,version:writer.endsWith('v2')?2:1,
      guard:deployer+'.'+(writer.startsWith('next-')?g2:g1),generation:gen,issuerKeyId:issuer(signer),expiryHeight:expiry},
    ...changes}
  const digest=commitment(q)
  const sig=signMessageHashRsv({privateKey:secret(signer),messageHash:digest})
  return {n,writer,q,digest,sig,tuple:Cl.stringify(quoteTuple(q))}
}
// Actual sponsored wire format, checked offline before invoking Clarity.
async function sponsored(o) {
  const publicKey=privateKeyToPublic(localKey('payer'))
  const sign=async (alter=false)=>{
    const tx=await unsignedPayment(o.q,publicKey,0n,o.sig)
    if (alter) tx.postConditionMode=PostConditionMode.Allow
    new TransactionSigner(tx).signOrigin(localKey('payer'))
    return sponsorTransaction({transaction:tx,sponsorPrivateKey:localKey('sponsor'),fee:300n,sponsorNonce:1n})
  }
  const verify=tx=>verifyPaymentBytes(tx.serializeBytes(),o.q,publicKey,0n,o.sig,{nonce:1n,maxFee:300n})
  const signed=await sign()
  assert.equal((await verify(signed)).txId,signed.txid())
  await assert.rejects(verify(await sign(true)),/BINDING_MISMATCH/)
  const [tuple,signature]=signed.payload.functionArgs
  assert.equal(Cl.stringify(tuple),o.tuple)
  assert.equal(signature.value,o.sig)
  console.log('Offline sponsored',o.writer,'txId',signed.txid(),'Q',o.digest,'modified postcondition rejected')
  return {...o,tuple:Cl.stringify(tuple),sig:signature.value}
}
function settle(label,o,expected=ok,who=payer) {
  check(label,who,call(o.writer,'settle',o.tuple+' 0x'+o.sig),expected,true)
  if (expected===ok) total+=Number(o.q.amount)
}
function audit(label,n,used,contract=g1) {
  const lookup=call(contract,'get-consumption',K(n))
  const probe=used?'(is-eq '+lookup+' (some {digest: 0x'+used.digest+', writer: '+principal(used.writer)+
    ', generation: u'+used.q.settlement.generation+', height: u'+(used.at??height)+'}))':'(is-none '+lookup+')'
  check(label+' history',payer,probe,'true',true)
  for (const [who,expected] of [[payer,50000-total],[payee,total]])
    check(label+' balance',payer,call(token,'balance',"'"+who),'u'+expected)
}
check('fund',payer,call(token,'fund',"'"+payer),ok)
const plan=call(g1,'schedule','u0 '+schedule(v1,1))
check('U06 unauthorized admin',payer,plan,err(403))
check('U06 activation too early',alice,call(g1,'schedule','u0 '+schedule(v1,1,1,initial+11)),err(400))
check('U06 first vote',alice,plan,pending)
check('U06 duplicate vote',alice,plan,err(403))
check('U06 different terms',bob,call(g1,'schedule','u0 '+schedule(v1,1,2)),pending)
check('U06 quorum',carol,plan,ok)
check('U06 stale vote',alice,call(g1,'schedule','u0 '+schedule(v2,1)),err(410))
approve(g1,'schedule',schedule(v2,1),1)
approve(g1,'schedule',schedule(v1,2,2),2,'U14 overlapping issuer')
approve(g1,'retire',principal(v1)+' u1 u'+retirement,3)
approve(g2,'schedule',schedule('next-'+v1,1,3),0)
approve(g2,'schedule',schedule('next-'+v2,1,3),1)
check('U06 direct guard',payer,call(g1,'consume',K(1)+' 0x'+key(1).pay+' u1 0x'+issuer(1)+' u'+retirement),err(403))
check('U06 forged writer',payer,call('forwarder','forge',K(1)+' 0x'+issuer(1)+' u'+retirement),err(403))
check('U06 forwarded admin',guardian,call('forwarder','pause'),err(403))
advance(12)
settle('U04 before A',order(1,v1),err(410))
advance(1)
for (const writer of [v1,v2]) settle('U06 no sponsor '+writer,order(1,'native-'+writer),err(401))
const direct=order(1,v1)
check('U06 forwarded settle',payer,call('forwarder','forward',direct.tuple+' 0x'+direct.sig),err(401),true)
settle('U06 truncated signature',{...direct,sig:'01'},err(401))
settle('U06 foreign operator',order(1,v1,1,1,retirement,{operatorId:'03'.repeat(32)}),err(400))
settle('U06 wrong payer',order(1,v1),err(401),bob)
settle('U06 wrong sponsor',order(1,v1,1,1,retirement,{sponsor:bob}),err(401))
settle('U02 V1 on V2',{...order(1,v1),writer:v2},err(400))
for (const [name,from,to] of [['network','u2147483648','u1'],['token',testnet.token,deployer+'.other'],
    ['guard',deployer+'.'+g1,deployer+'.'+g2],['amount','u125','u126'],['payee',payee,bob]]) {
  const o=order(1,v1)
  const tuple=o.tuple.replace(from,to)
  assert.notEqual(o.tuple,tuple)
  settle('U02 altered '+name,{...o,tuple},err(['amount','payee'].includes(name)?401:400))
}
settle('U02 wrong issuer',order(1,v1,1,2),err(403))
settle('U04 E > R',order(1,v1,1,1,retirement+1),err(410))
settle('U05 zero amount',{...order(1,v1),tuple:order(1,v1).tuple.replace('u125','u0')},err(400))
for (const amount of ['501','502','50001']) {
  settle('U05 token '+amount,order(1,v1,1,1,retirement,{amount}),err(amount==='50001'?1:amount))
  audit('U05 rollback',1)
}
const outstanding=await sponsored(order(1,v1))
settle('U01 new V2',await sponsored(order(2,v2)))
settle('U01 pending V1',outstanding)
audit('U01',1,outstanding)
for (const [n,first,second] of [[3,v1,v2],[4,v2,v1]]) {
  const paid=order(n,first)
  settle('U03 '+first+' first',paid)
  settle('U03 '+second+' replay',order(n,second),err(409))
  audit('U03',n,paid)
}
settle('U14 rotated key',order(5,v1,2,2))
settle('U03 new payer same K',order(5,v2,1,1,retirement,{payer:carol}),err(409),carol)
check('pause',guardian,call(g1,'pause'),ok)
settle('paused',order(6,v1),err(423))
audit('paused',1,outstanding)
check('guardian cannot resume',guardian,call(g1,'resume','u5'),err(403))
approve(g1,'resume','',5)
settle('U09 before revoke',order(6,v2))
approve(g1,'retire',principal(v2)+' u1 u0',6)
settle('U09 after revoke',order(7,v2),err(403))
settle('U07 rollback same K',order(6,v1,2,2),err(409))
settle('U07 rollback new K',order(7,v1,2,2,retirement,{subjectHash:'ab'.repeat(32)}))
check('U07 no reactivation',alice,call(g1,'schedule','u7 '+schedule(v2,1,2,height+12)),err(410))
approve(g1,'schedule',schedule(v2,2,2,height+12),7)
advance(19)
const last={...order(8,v1),at:height}
settle('U04 E-1 R-1',last)
settle('U07 old generation',order(9,v2),err(403))
settle('U07 fresh generation',order(9,v2,2,2))
advance(1)
settle('U04 E',order(10,v1),err(410))
check('U04 R',payer,call(g1,'check-writer',principal(v1)+' u1 0x'+issuer(1)+' u'+retirement),err(410))
audit('U04 history after R',8,last)
const E=height+24
const emergency=order(10,v2,2,2,E)
approve(g1,'revoke-issuer','0x'+issuer(2),8)
settle('U14 emergency',emergency,err(403))
check('U14 no reuse of blocked issuer',alice,call(g1,'schedule','u9 '+schedule(v1,3,2,height+12)),err(400))
settle('U10 G2 before seal',order(10,'next-'+v1,1,3,E),err(423))
check('U10 seal requires pause',alice,call(g1,'seal','u9 '+principal(g2)),err(400))
check('U10 pause',guardian,call(g1,'pause'),ok)
approve(g1,'seal',principal(g2),10)
check('U10 another successor',alice,call(g1,'seal','u11 '+principal(v2)),err(423))
check('U10 no reopening',bob,call(g1,'resume','u11'),err(423))
settle('U11 historic K',order(8,'next-'+v2,1,3,E),err(409))
audit('U11 consolidated',8,last,g2)
const migrated=order(11,'next-'+v2,1,3,E)
check('U12 fail reader',alice,call('history','set-offline','true'),ok)
settle('U12 unavailable history',migrated,err(503))
audit('U12 no partial effects',11,undefined,g2)
check('U12 restore reader',alice,call('history','set-offline','false'),ok)
settle('U11 new K',migrated)
settle('U11 rollback G2',order(11,'next-'+v1,1,3,E),err(409))
audit('U11 G2',11,migrated,g2)

check('U10 sealed schedule',alice,call(g1,'schedule','u11 '+schedule(v2,3,3,height+12)),err(423))
check('U10 sealed pause',guardian,call(g1,'pause'),err(423))
check('U10 sealed status',payer,"(is-eq (get successor "+call(g1,'get-status')+") (some "+principal(g2)+"))",'true')
const results=run(commands.join('\n'))
console.log('height / case / result / runtime / reads / read bytes / writes / write bytes')
const peak={}
for (const {label,index,expected,cost,height} of checks) {
  const result=results[index]??''
  const actual=result.split('\n').at(-1)
  assert.equal(actual,expected,label+' at '+height+' '+result.slice(-450))
  if (!cost) {
    if (label!=='height') console.log(height,label,actual)
    continue
  }
  const metrics=[...result.matchAll(/^\| (Runtime|Read count|Read length \(bytes\)|Write count|Write length \(bytes\))\s+\|\s+(\d+)\s+\|\s+(\d+)/gm)]
  assert.equal(metrics.length,5,label)
  for (const [,metric,used,limit] of metrics) {
    const pct=100*Number(used)/Number(limit)
    peak[metric]=Math.max(peak[metric]??0,pct)
    assert.ok(pct<limitPercent,label+' over budget '+metric)
  }
  console.log(height,label,actual,metrics.map(m=>m[2]).join('/'))
}
console.log('Cost threshold',limitPercent,'% per metric. Peak % of Simnet limits',peak)
console.log(checks.length,'checks passed · transferred',total,'simulated sats')
