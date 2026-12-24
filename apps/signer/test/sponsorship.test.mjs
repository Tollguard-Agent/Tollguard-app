import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { generateKeyPairSync,X509Certificate,hash,randomBytes } from 'node:crypto'
import { mkdtempSync,readFileSync,writeFileSync,rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Cl,deserializeTransaction,getAddressFromPrivateKey,privateKeyToPublic,randomPrivateKey } from '@stacks/transactions'
import { commitment,paymentOption,deliveryHash } from '@tollguard-stacks/protocol'
import { consumption } from '../strict-pilot.mjs'
import { executeStrict,guard } from './strict-simnet.mjs'
import { strictIssuer,strictHeight,testnetNode,remoteAuthority } from '@tollguard/sponsorship'
import { openAuthority,signerServer } from '../dist/index.js'
import { worker } from '../../worker/dist/index.js'
import { facilitator } from '../../api/dist/facilitator.js'
import { localDatabase,repository,queue } from '../../../packages/storage/dist/index.js'
import { stacksWallet,createTollguardClient,openPurchaseStore,requestHash } from '../../../packages/sdk/dist/buyer.js'

const id=()=>randomBytes(32).toString('hex')
const read=name=>readFileSync('.secrets/'+name,'utf8')
const sqlFor=name=>input=>execFileSync('docker',['compose','exec','-T','postgres','psql','-XAtq',
  '-U','postgres','-d',name,'-v','ON_ERROR_STOP=1'],{input,encoding:'utf8'}).trim()
const admin=sqlFor('tollguard_test')
const origin='https://merchant.example'
const payee='ST000000000000000000002AMW42H'
async function listen(t,server) {
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>server.close())
  return '127.0.0.1:'+server.address().port
}
function certificate(dir,name) {
  const key=join(dir,name+'.key'),cert=join(dir,name+'.pem')
  execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-subj','/CN='+name,
    '-days','1','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert],{stdio:'ignore'})
  return {key:readFileSync(key),cert:readFileSync(cert)}
}

async function setup(t,mode,daily=900n,depth=2,strict=false,poolSize=4,fixture={}) {
  const admin=sqlFor(fixture.name??'tollguard_test')
  const env={TOLLGUARD_PG_DATABASE:fixture.name}
  const dir=mkdtempSync(join(tmpdir(),'tg-sponsor-'))
  const operator=fixture.operator??id(),merchant=fixture.merchant??id(),delegation=id(),credential=id()
  const privateKey=randomPrivateKey(), sponsor=getAddressFromPrivateKey(privateKey,'testnet')
  const actor=hash('sha256',credential)
  const db=database('app',read('pg-app'),poolSize,env), work=database('worker',read('pg-worker'),4,env)
  const key=randomBytes(32),jobs=queue(work)
  const app=workerConfig=>worker({key,jobs,chain,routes:[{operatorId:operator,sponsor,mode,authority:workerConfig}]})
  const data={nonce:7n,stx:300n,sats:125n,fee:300n,seen:'unknown',broadcasts:0,signs:0,lookups:0}
  const issuerKey=fixture.issuerKey??randomPrivateKey()
  const writers=[1,2].map(version=>({contract:guard.split('.')[0]+'.settlement-v'+version,version,guard,
    generation:version,issuerKeyId:hash('sha256',Buffer.from(privateKeyToPublic(issuerKey),'hex'))}))
  const issuer=strictIssuer([{operatorId:operator,privateKey:issuerKey,writers}])
  const chain={
    async strict(intent,writer) {
      data.guardReads=(data.guardReads??0)+1
      if (data.guardReads===data.revokeAt) data.blocked=true
      if (data.blocked || intent.operatorId!==operator || !writers.some(w=>w.contract===writer.contract)) throw Error()
      return data.height??98
    },
    async payer(){if (data.outage) throw Error('offline'); return {available:data.sats,nonce:data.payerNonce??0n}},
    async sponsor(){return {available:data.stx,nonce:data.nonce,busy:data.busy}},
    async estimate(){return data.fee},
    async observe(txId){assert.equal(txId,data.txId);return data.seen},
    async broadcast(bytes){
      data.broadcasts++
      data.bytes=bytes
      const tx=deserializeTransaction(bytes)
      data.txId=tx.txid()
      assert.equal(tx.auth.sponsorSpendingCondition.nonce,data.nonce)
      assert.equal(tx.auth.sponsorSpendingCondition.fee,data.fee)
      if (data.dropBroadcast) throw Error('timeout')
      return data.txId
    },
  }
  const options={file:join(dir,'authority.sqlite'),key:randomBytes(32),chain,privateKey,
    policy:{operatorId:operator,mode,writers:strict?writers:[],merchants:{[merchant]:[payee]},daily,maxFee:300n}}
  let journal=openAuthority({...options,create:true})
  const proxy={
    async sign(order){
      data.signs++
      data.order=order
      if (data.beforeSign) throw Error('lost before signing')
      return journal.sign(order)
    },
    async lookup(order){data.lookups++;return journal.lookup(order)},
    async reconcile(order){return journal.reconcile(order)},
  }
  const server=certificate(dir,'server'),client=certificate(dir,'client')
  const address=await listen(t,signerServer(proxy,{...server,ca:client.cert},new X509Certificate(client.cert).fingerprint256))
  const remote=remoteAuthority('https://'+address,{...client,ca:server.cert})
  const authority={...remote, async sign(order) {
    const result=await remote.sign(order)
    if (data.dropSign) throw Error('lost response')
    return result
  }}
  const api=await listen(t,facilitator(repository(db,{chain,key,issuer:strict?issuer:undefined})))
  const base='http://'+api+'/internal/v1/'+operator+'/'+merchant
  const auth={authorization:'Bearer '+credential,'content-type':'application/json'}
  admin(`BEGIN;
    INSERT INTO access_grants VALUES ('${actor}','${operator}','${merchant}','platform',true,true,now()+interval '1 hour',null);
    INSERT INTO resource_policies VALUES ('${operator}','${merchant}','daily',1,'${requestHash(origin+'/daily')}',
      '${payee}','${sponsor}','${mode}',125,${depth},true,'${origin}');
    INSERT INTO sponsor_routes VALUES ('${operator}','${merchant}','${actor}','${sponsor}','${mode}','${delegation}',300,true);
    INSERT INTO sponsor_limits VALUES ('wallet','${sponsor}',1200),('merchant','${operator}:${merchant}',900),
      ('delegation','${operator}:${delegation}',600);
    COMMIT;`)
  const rotate=writer=>admin(`UPDATE resource_policies SET strict_deployment='${JSON.stringify(writer)}'
    WHERE operator_id='${operator}' AND merchant_id='${merchant}'`)
  if (strict) rotate(writers[0])
  const store=openPurchaseStore({path:join(dir,'buyer.sqlite'),agentId:'test',key:randomBytes(32),create:true})
  t.after(async()=>{
    store.close();journal.close()
    await Promise.all([db.end(),work.end()])
    admin(`BEGIN;
      DELETE FROM quote_nonces WHERE operator_id='${operator}' AND merchant_id='${merchant}';
      DELETE FROM sponsor_attempts WHERE operator_id='${operator}' AND merchant_id='${merchant}';
      DELETE FROM sponsor_limits WHERE subject IN ('${sponsor}','${operator}:${merchant}','${operator}:${delegation}');
      DELETE FROM sponsor_routes WHERE operator_id='${operator}' AND merchant_id='${merchant}';
      DELETE FROM offers WHERE operator_id='${operator}' AND merchant_id='${merchant}';
      DELETE FROM resource_policies WHERE operator_id='${operator}' AND merchant_id='${merchant}';
      DELETE FROM access_grants WHERE operator_id='${operator}' AND merchant_id='${merchant}';
      COMMIT;`)
    rmSync(dir,{recursive:true,force:true})
  })
  async function buy(payer=randomPrivateKey()) {
    let result
    const wallet=stacksWallet({publicKey:privateKeyToPublic(payer),nextNonce:async()=>0n,authorize:async s=>{s.signOrigin(payer)}})
    const buyer=createTollguardClient({origin,wallet,store,network:'testnet',operatorId:operator,merchantId:merchant,
      resources:{'/daily':{resource:'daily',version:1,mode:'standard',payee,depth,sponsors:{[mode]:sponsor}}},
      async transport(url,{headers:h}){
        if (h['tollguard-operation']==='quote') {
          const r=await fetch(base+'/offers',{method:'POST',headers:auth,body:JSON.stringify({resource:'daily',
            purchaseId:h['tollguard-purchase-id'],requestHash:requestHash(url),payer:h['tollguard-payer'],
            deliveryHash:deliveryHash(h['tollguard-delivery-key'])})})
          data.q=(await r.json()).terms
          const msg={x402Version:2,resource:{url},accepts:[paymentOption(data.q)]}
          return new Response(null,{status:402,headers:{'payment-required':Buffer.from(JSON.stringify(msg)).toString('base64')}})
        }
        if (h['tollguard-operation']==='status') {
          const response=await fetch(base+'/buyer/payments/'+data.q.payId,{headers:{...auth,...h}})
          return new Response(response.body,{status:response.status,headers:response.headers})
        }
        if (h['tollguard-operation']==='resume')
          return deliverStandard({base,credential,payId:data.q.payId,url,proof:h},data.handler)
        data.payment=h['payment-signature']
        const payload=JSON.parse(Buffer.from(h['payment-signature'],'base64')).payload
        const endpoint=base+'/buyer/payments/'+payload.payId
        const submit=()=>fetch(endpoint,{method:'POST',headers:{...auth,...h},body:JSON.stringify({url})})
        const r=await submit()
        result={code:r.status,...await r.clone().json(),submit}
        return new Response(r.body,{status:r.status,headers:r.headers})
      }})
    const operationId=id()
    const sdk=await buyer.get('/daily',{operationId,maxSats:125n})
    assert.ok(result,sdk.code)
    if (result.code===202) assert.equal(sdk.status,'pending')
    return {...result,operationId,buyer}
  }
  async function row(payId) {
    const [r]=await work`SELECT * FROM sponsor_attempts WHERE pay_id=${payId}`
    return r
  }
  async function advance(payId) {
    const r=await row(payId)
    await work`UPDATE sponsor_attempts SET next_check=now() WHERE pay_id=${payId}`
    assert.equal(await app(authority)(r.attempt_id),true)
    return row(payId)
  }
  function reconcileCli(attempt) {
    const config=join(dir,'worker.json')
    const keyFile=join(dir,'vault.key')
    writeFileSync(keyFile,key.toString('hex'),{mode:0o600})
    writeFileSync(config,JSON.stringify({node:'https://testnet.invalid',routes:[{
      mode,operatorId:operator,sponsor,endpoint:'https://'+address,
      ca:join(dir,'server.pem'),cert:join(dir,'client.pem'),key:join(dir,'client.key')
    }]}))
    const output=execFileSync(process.execPath,['apps/worker/dist/main.js','--reconcile',attempt],{
      env:{TOLLGUARD_WORKER_CONFIG:config,TOLLGUARD_SPONSORSHIP_KEY_FILE:keyFile,
        TOLLGUARD_PG_WORKER_PASSWORD_FILE:'.secrets/pg-worker'},encoding:'utf8'})
    return JSON.parse(output)
  }
  return {dir,db,jobs,reconcileCli,reconcile:attempt=>app(authority)(attempt,true),writers,rotate,chain,policy:options.policy,store,credential,buy,row,advance,data,remote,actor,operator,sponsor,delegation,merchant,work,base,auth,
    restart(){journal.close();journal=openAuthority(options)}}
}

for (const mode of ['managed','byos']) {
  test(mode+' · liquid sBTC, STX, exact fee, failed provider and cap',async t=>{
    const {buy,data,advance,row}=await setup(t,mode)
    data.sats=124n
    const short=await buy()
    assert.equal(short.code,422)
    assert.equal(short.error,'PAYER_INSUFFICIENT_SBTC')
    assert.equal(await row(data.q.payId),undefined)
    data.sats=125n;data.outage=true
    const offline=await buy()
    assert.equal(offline.error,'DEPENDENCY_UNAVAILABLE')
    data.outage=false
    assert.equal((await offline.submit()).status,400)
    data.fee=301n
    assert.equal((await buy()).error,'SPONSOR_POLICY')
    data.fee=300n;data.stx=299n
    const rejected=await buy()
    assert.equal(rejected.code,503)
    assert.equal(rejected.error,'SPONSOR_INSUFFICIENT_STX')
    assert.equal(await row(data.q.payId),undefined)
    assert.equal(data.signs,0)
    data.stx=300n
    assert.equal((await rejected.submit()).status,400)
    const first=await buy()
    assert.equal(first.code,202)
    data.stx=299n
    const denied=await advance(first.payId)
    assert.equal(denied.state,'denied',denied.error)
    assert.equal(denied.error,'SPONSOR_INSUFFICIENT_STX')
    assert.equal(data.broadcasts,0)
    data.stx=300n
    data.busy=true
    const blocked=await buy()
    assert.equal(blocked.error,'SPONSOR_NONCE_CONFLICT')
    assert.equal(await row(data.q.payId),undefined)
    data.busy=false
    const second=await buy()
    const accepted=await advance(second.payId)
    assert.equal(accepted.state,'submitted',accepted.error)
    assert.equal(accepted.sponsor_nonce,'7')
    assert.equal(data.broadcasts,1)
  })

  test(mode+' · response lost twice, durable attempt recovery, no duplicate signing or transmission',async t=>{
    const {buy,data,row,advance,restart,remote,base,auth}=await setup(t,mode)
    const first=await buy()
    assert.equal(first.code,202)
    assert.equal((await first.submit()).status,400)
    data.dropSign=true
    const signed=await advance(first.payId)
    assert.equal(signed.state,'signing')
    assert.equal(data.signs,1)
    assert.ok(data.order)
    assert.ok(!signed.origin_box.includes(data.order.origin))
    assert.equal((await buy()).error,'SPONSOR_BUSY')
    restart()
    data.dropBroadcast=true
    const lost=await advance(first.payId)
    assert.equal(lost.state,'broadcasting',lost.error)
    assert.equal(lost.tx_id,data.txId)
    assert.equal(data.lookups,1)
    assert.equal((await advance(first.payId)).state,'broadcasting')
    data.seen='seen'
    assert.equal((await advance(first.payId)).state,'submitted')
    data.seen='included';data.nonce++
    assert.equal((await advance(first.payId)).state,'spent')
    assert.equal(data.broadcasts,1)
    assert.equal(data.signs,1)
    const original=data.order
    await assert.rejects(remote.sign({...original,fee:'290'}))
    const recovered=await remote.lookup(original)
    assert.equal(recovered.state,'signed')
    assert.equal(deserializeTransaction(recovered.bytes).txid(),data.txId)
    const status=await (await fetch(base+'/payments/'+first.payId,{headers:auth})).json()
    assert.equal(status.settlement,'submitted')
    assert.equal(status.canResume,false)
    assert.equal((await row(first.payId)).fee,'300')
  })
}

test('S05 · concurrent approvals cannot spend past the delegation budget',async t=>{
  const {buy,advance,data,operator,delegation}=await setup(t,'byos')
  admin(`UPDATE sponsor_limits SET daily=300 WHERE kind='delegation' AND subject='${operator}:${delegation}'`)
  const results=await Promise.all([buy(),buy(),buy(),buy()])
  const winners=results.filter(r=>r.code===202)
  assert.equal(winners.length,1)
  assert.equal(results.filter(r=>r.error==='SPONSOR_BUDGET_EXCEEDED').length,3)
  const {payId}=winners[0]
  assert.equal((await advance(payId)).state,'submitted')
  data.seen='included';data.nonce++
  assert.equal((await advance(payId)).state,'spent')
  assert.equal((await buy()).error,'SPONSOR_BUDGET_EXCEEDED')
  assert.equal(data.broadcasts,1)
})

test('T05 X13 · merchant and wallet ceilings, revocation and stale payer nonce',async t=>{
  const {buy,advance,data,operator,merchant,sponsor,actor}=await setup(t,'managed')
  for (const [kind,subject] of [['merchant',operator+':'+merchant],['wallet',sponsor]]) {
    admin(`UPDATE sponsor_limits SET daily=299 WHERE kind='${kind}' AND subject='${subject}'`)
    assert.equal((await buy()).error,'SPONSOR_BUDGET_EXCEEDED')
    admin(`UPDATE sponsor_limits SET daily=600 WHERE kind='${kind}' AND subject='${subject}'`)
  }
  data.payerNonce=1n
  assert.equal((await buy()).error,'PAYER_NONCE_MISMATCH')
  data.payerNonce=0n
  const payment=await buy()
  admin(`UPDATE sponsor_routes SET enabled=false WHERE credential_hash='${actor}'`)
  assert.equal((await advance(payment.payId)).state,'denied')
  assert.equal((await buy()).error,'SPONSOR_POLICY')
  assert.equal(data.signs,0)
  assert.equal(data.broadcasts,0)
})

test('T15 · sponsor rejects stale nonce',async t=>{
  const {buy,advance,data}=await setup(t,'byos')
  const first=await buy()
  assert.equal((await advance(first.payId)).state,'submitted')
  data.seen='included';data.nonce++
  assert.equal((await advance(first.payId)).state,'spent')
  data.nonce--
  const second=await buy()
  assert.equal((await advance(second.payId)).error,'SPONSOR_NONCE_CONFLICT')
  assert.equal(data.broadcasts,1)
})

test('BYOS · the holder budget is stricter than the facilitator allowance',async t=>{
  const {buy,advance,data}=await setup(t,'byos',300n)
  const first=await buy()
  assert.equal((await advance(first.payId)).state,'submitted')
  data.seen='included';data.nonce++
  assert.equal((await advance(first.payId)).state,'spent')
  const second=await buy()
  assert.equal(second.code,202)
  assert.equal((await advance(second.payId)).error,'SPONSOR_BUDGET_EXCEEDED')
  assert.equal(data.broadcasts,1)
})

import { createPrivateKey } from 'node:crypto'
import { testnet,signGet } from '@tollguard-stacks/protocol'
import { deliverStandard } from '../../../packages/sdk/dist/index.js'
import { journal } from '../../../packages/sdk/dist/purchases.js'
import { observations } from '../../../packages/storage/dist/index.js'
import { observer } from '../../worker/dist/observer.js'

function chainFixture(ctx,payId) {
  const {work,base,auth,data}=ctx
  const h=n=>'0x'+hash('sha256',String(n))
  const state={tip:100,fork:Infinity,raw:'0x'+data.bytes}
  const b=n=>h(n+(n>=state.fork?10000:0))
  const tx={tx_id:'0x'+data.txId,tx_status:'success',tx_type:'contract_call',
    canonical:true,microblock_canonical:true,is_unanchored:false,block_height:100,block_hash:b(100),
    sponsored:true,sponsor_address:ctx.sponsor,sender_address:data.q.payer,
    contract_call:{contract_id:testnet.token,function_name:'transfer'},tx_result:{hex:'0x0703'},
    event_count:1,events:[{event_type:'fungible_token_asset',asset:{asset_event_type:'transfer',
      asset_id:testnet.token+'::'+testnet.asset,sender:data.q.payer,recipient:payee,amount:'125'}}]}
  if (data.q.mode==='strict') {
    const q=data.q,s=q.settlement
    tx.contract_call={contract_id:s.contract,function_name:'settle'}
    const event=Cl.tuple({
      key:Cl.tuple({operator:Cl.bufferFromHex(q.operatorId),merchant:Cl.bufferFromHex(q.merchantId),
        pay:Cl.bufferFromHex(payId)}),
      consumption:Cl.tuple({digest:Cl.bufferFromHex(commitment(q)),writer:Cl.principal(s.contract),
        generation:Cl.uint(s.generation),height:Cl.uint(100)}),
    })
    tx.events.unshift({event_type:'smart_contract_log',contract_log:{
      contract_id:s.guard,topic:'print',value:{hex:'0x'+Cl.serialize(event)}}})
    tx.event_count=2
  }
  const listed=n=>({height:n,canonical:true,block_time:Math.floor(Date.now()/1000)-(state.delay??0),hash:b(n),
    index_block_hash:h(b(n)),parent_block_hash:b(n-1),parent_index_block_hash:state.broken?h(-1):h(b(n-1))})
  async function read(path) {
    if (state.offline) throw Error()
    if (path==='/v2/info') return {network_id:testnet.chainId,stacks_tip_height:state.tip,stacks_tip:b(state.tip).slice(2)}
    if (path.startsWith('/extended/v2/blocks/')) return listed(Number(path.split('/').pop()))
    const page=/^\/extended\/v2\/blocks\?limit=(\d+)&offset=(\d+)$/.exec(path)
    if (page) return {results:Array.from({length:Number(page[1])},(_,i)=>listed(state.tip-Number(page[2])-i))}
    if (path.endsWith('/raw')) return {raw_tx:state.raw}
    assert.equal(path,'/extended/v1/tx/0x'+data.txId)
    return state.missing?null:tx
  }
  const db=observations(work)
  const status=async()=> (await fetch(base+'/payments/'+payId,{headers:auth})).json()
  const tick=async()=>{
    assert.equal(await observer(db,read)(payId),true)
    return status()
  }
  return {state,tx,tick,status,b,db}
}

async function watching(t,depth=2) {
  const ctx=await setup(t,depth===1?'byos':'managed',900n,depth)
  const {data,buy,advance,work,store,base,credential,auth}=ctx
  const {payId,operationId,buyer}=await buy()
  assert.equal((await advance(payId)).state,'submitted')
  const secret=journal(store).read(operationId).purchase.secret
  const key=createPrivateKey({key:Buffer.from(secret,'base64'),type:'pkcs8',format:'der'})
  const url=origin+'/daily'
  const proof=(op='resume')=>signGet(url,op,{'tollguard-merchant':ctx.merchant,
    'tollguard-purchase-id':data.q.purchaseId,'tollguard-payer':data.q.payer,
    ...(op==='resume'?{'tollguard-resume':payId}:{'payment-signature':data.payment})},key)
  const {state,tx,tick,status,b,db}=chainFixture(ctx,payId)
  let count=0
  data.handler=async()=>{count++;return new Response('paid')}
  const deliver=async (backend=base,fn=data.handler)=>deliverStandard(
    {base:backend,credential,payId,url,proof:await proof()},fn)
  return {...ctx,state,tx,tick,status,proof,deliver,payId,url,b,db,executions:()=>count,resume:()=>buyer.resume(operationId)}
}

test('M05 · Standard, depth 2, forks before/after delivery, 100 fresh requests on two replicas',async t=>{
  const {state,tx,b,tick,status,deliver,proof,executions,base,auth,payId,url,db}=await watching(t)
  state.missing=true
  assert.equal((await tick()).settlement,'submitted')
  state.missing=false
  assert.deepEqual((await tick()).confirmations,{observed:1,required:2})
  assert.equal((await deliver()).status,409)
  state.tip=101
  state.broken=true
  assert.equal((await tick()).error,'BROKEN_ANCESTRY')
  state.broken=false
  assert.equal((await tick()).canResume,true)
  const stale=await db.read(payId)
  state.fork=101
  assert.equal((await tick()).error,'REORG')
  assert.equal(await db.save(stale,{settlement:'confirmed',observed:2,cursor:stale.cursor}),false)
  assert.equal((await deliver()).status,409)
  assert.equal((await tick()).canResume,true)
  state.fork=100
  assert.equal((await tick()).settlement,'reconciling')
  tx.block_hash=b(100)
  assert.equal((await tick()).canResume,true)
  const pool=localDatabase(read('pg-app'))
  t.after(()=>pool.end())
  const other='http://'+await listen(t,facilitator(repository(pool)))+new URL(base).pathname
  const results=await Promise.all(Array.from({length:100},(_,i)=>deliver(i%2?base:other)))
  assert.equal(results.filter(r=>r.status===409).length,99)
  assert.equal(await results.find(r=>r.status===200).text(),'paid')
  assert.equal(executions(),1)
  assert.equal((await status()).delivery,'served')
  const replay=await fetch(base+'/buyer/payments/'+payId,{method:'POST',headers:{...auth,...await proof('pay')},
    body:JSON.stringify({url})})
  assert.equal(replay.status,409)
  assert.equal((await replay.json()).error,'PAYMENT_REPLAY')
  state.fork=Infinity
  const incident=await tick()
  assert.equal(incident.incident,true)
  assert.equal(incident.delivery,'served')
  tx.block_hash=b(100)
  assert.equal((await tick()).canResume,false)
  assert.equal((await deliver()).status,409)
  assert.equal(executions(),1)
})

test('M05 · BYOS depth 1, invalid evidence, outage, stale view, uncertain execution',async t=>{
  const {state,tx,tick,status,deliver,data,payId}=await watching(t,1)
  const asset=tx.events[0].asset
  for (const [obj,k,v] of [[asset,'amount','1'],[asset,'recipient',data.q.payer],[asset,'asset_id','other'],
    [asset,'sender',payee],[tx,'tx_id','0x'+id()],[tx,'block_hash','0x'+id()],[tx,'canonical',false],
    [tx,'event_count',2],[state,'raw',state.raw+'00']]) {
    const old=obj[k];obj[k]=v
    assert.equal((await tick()).canResume,false,k)
    obj[k]=old
  }
  tx.tx_status='abort_by_response'
  assert.equal((await tick()).settlement,'failed')
  tx.tx_status='success'
  assert.equal((await tick()).canResume,true)
  state.delay=130
  assert.equal((await tick()).canResume,false)
  state.delay=0
  state.offline=true
  assert.equal((await tick()).settlement,'reconciling')
  assert.equal((await deliver()).status,409)
  state.offline=false
  assert.equal((await tick()).canResume,true)
  admin(`UPDATE payment_views SET checked_at=now()-interval '31 seconds' WHERE pay_id='${payId}'`)
  assert.equal((await status()).error,'STALE_OBSERVATION')
  assert.equal((await deliver()).status,409)
  await tick()
  await assert.rejects(deliver(undefined,async()=>{throw Error('lost')}),/DELIVERY_UNCERTAIN/)
  assert.equal((await status()).delivery,'uncertain')
  assert.equal((await deliver()).status,409)
})

test('M05 · SDK resumes a signed Standard purchase with no second broadcast',async t=>{
  const {state,tick,resume,executions,data,status}=await watching(t)
  state.tip=101
  assert.equal((await tick()).canResume,true)
  await new Promise(resolve=>setTimeout(resolve,2100))
  const result=await resume()
  assert.equal(result.status,'delivered',result.code)
  assert.equal(await result.response.text(),'paid')
  assert.equal((await status()).delivery,'served')
  assert.equal(data.broadcasts,1)
  assert.equal(executions(),1)
})

test('M05 · a delivered purchase observed far behind the tip is re-verified in one observation',async t=>{
  const {state,tick,resume}=await watching(t)
  state.tip=101
  assert.equal((await tick()).canResume,true)
  await new Promise(resolve=>setTimeout(resolve,2100))
  const result=await resume()
  assert.equal(result.status,'delivered',result.code)
  assert.equal(await result.response.text(),'paid')
  // Nothing observes a closed purchase: days later the tip is hundreds of blocks ahead.
  state.tip=400
  const later=await tick()
  assert.equal(later.settlement,'confirmed')
  assert.deepEqual(later.confirmations,{observed:301,required:2})
  assert.equal(later.delivery,'served')
  assert.deepEqual((await tick()).confirmations,{observed:301,required:2})
  // A reorg below the stored last block is still reported, and the next observation catches up
  // on the new chain without flagging the delivered payment.
  state.fork=390
  state.tip=500
  assert.equal((await tick()).error,'REORG')
  const recovered=await tick()
  assert.equal(recovered.settlement,'confirmed')
  assert.deepEqual(recovered.confirmations,{observed:401,required:2})
  assert.equal(recovered.incident,false)
})

test('M05 · lost reservation response, two new replicas and no automatic re-execution',async t=>{
  const {base,auth,state,tick,url,proof,payId,status,executions,deliver}=await watching(t)
  state.tip=114
  assert.equal((await tick()).error,'BACKFILL')
  assert.equal((await tick()).confirmations.observed,15)
  const post=(h,target)=>fetch(base+'/buyer/payments/'+payId+'/delivery',
    {method:'POST',headers:{...auth,...h},body:JSON.stringify({url:target})})
  assert.equal((await post(await proof(),url+'?other')).status,400)
  const headers=await proof()
  const response=await post(headers,url)
  assert.equal(response.status,200)
  await response.body.cancel()
  assert.equal((await post(headers,url)).status,400)
  assert.equal((await status()).delivery,'reserved')
  admin(`UPDATE deliveries SET reserved_at=now()-interval '31 seconds' WHERE pay_id='${payId}'`)
  for (let n=0;n<2;n++) {
    const pool=localDatabase(read('pg-app'))
    t.after(()=>pool.end())
    const backend='http://'+await listen(t,facilitator(repository(pool)))+new URL(base).pathname
    assert.equal((await deliver(backend)).status,409)
  }
  assert.equal((await status()).delivery,'uncertain')
  assert.equal(executions(),0)
})

import { PaymentRequiredV2Schema,PaymentPayloadV2Schema } from '@x402/core/schemas'
import express from 'express'
import { Hono } from 'hono'
import { createAdaptorServer } from '@hono/node-server'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { decodePaymentRequiredHeader,decodePaymentSignatureHeader,decodePaymentResponseHeader,
  encodePaymentSignatureHeader } from '@x402/core/http'
import * as expressAdapter from '../../../packages/express/dist/index.js'
import * as honoAdapter from '../../../packages/hono/dist/index.js'
import { routeX402 } from '../../../packages/sdk/dist/x402.js'

async function merchant(t,framework,route,handler,probe) {
  const isExpress=framework==='Express'
  const app=isExpress?express():new Hono()
  const adapter=isExpress?expressAdapter:honoAdapter
  if (isExpress) app.use((req,res,next)=>{res.set('Cache-Control','public').vary('Accept-Encoding');next()})
  else app.use(async(c,next)=>{c.header('Cache-Control','public');c.header('Vary','Accept-Encoding');await next()})
  app.get('/daily',adapter.protect(route,handler))
  app.get('/v1/payments/:payId',adapter.paymentStatus(route))
  if (probe) {
    if (isExpress) app.get(probe.path,(_,res)=>res.set('Cache-Control','public, max-age=120').type('css').send('/* control */'))
    else app.get(probe.path,c=>c.body('/* control */',200,{'Cache-Control':'public, max-age=120','Content-Type':'text/css'}))
  }
  const server=isExpress?createServer(app):createAdaptorServer({fetch:app.fetch})
  if (probe) return probe.listen(t,server)
  return 'http://'+await listen(t,server)
}

for (const strict of [false,true]) for (const framework of ['Express','Hono']) for (const scenario of ['fast','fast-byos','pending','race']) {
  const mode=['pending','fast-byos'].includes(scenario)?'byos':'managed'
  test((strict?'M08':'M06')+' · '+framework+' '+mode+' '+scenario+' · x402 v2 HTTP',async t=>{
    const ctx=await setup(t,mode,900n,2,strict)
    const deployment=ctx.writers[scenario==='fast-byos'?1:0]
    if (strict) ctx.rotate(deployment)
    const {base,credential,data,operator,merchant:merchantId,store,sponsor,advance,row}=ctx
    const route={base,credential,origin,mode:strict?'strict':'standard',path:'/daily',version:1,resource:'daily',amountSats:125n,
      waitMs:scenario==='pending'?0:8000}
    let executions=0,signatures=0,legacy=0
    const handler=async()=>{
      executions++
      return new Response('paid',{headers:{Vary:'Origin','Cache-Control':'public'}})
    }
    const host=await merchant(t,framework,route,handler)
    const other=await merchant(t,framework==='Hono'?'Express':'Hono',route,handler)
    const discovery=await fetch(host+'/daily')
    assert.equal(discovery.status,402)
    assert.equal(discovery.headers.has('payment-required'),false)
    assert.equal((await fetch(host+'/daily?other')).status,400)
    assert.equal((await fetch(host+'/daily',{method:'HEAD'})).status,405)
    const payer=randomPrivateKey(),operationId=id()
    const wallet=stacksWallet({publicKey:privateKeyToPublic(payer),nextNonce:async()=>0n,
      authorize:async s=>{signatures++;s.signOrigin(payer)}})
    const calls=[],sizes={}
    let winner,fail,competing,quote,key,payment
    const url=origin+'/daily'
    async function proof(op='resume',encoded=payment) {
      return signGet(url,op,{'tollguard-merchant':merchantId,'tollguard-purchase-id':data.q.purchaseId,
        'tollguard-payer':data.q.payer,...(op==='resume'?{'tollguard-resume':data.q.payId}:
        {'payment-signature':encoded})},key)
    }
    async function confirm() {
      const {payId}=data.q
      for (let i=0;i<120 && !(await row(payId));i++) await delay(25)
      if (strict && scenario==='pending') {
        assert.equal(data.q.sponsorship,'byos')
        assert.equal(data.q.sponsor,sponsor)
      }
      assert.equal((await advance(payId)).state,'submitted')
      const fixture=chainFixture(ctx,payId)
      // A waiting HTTP handler can reserve immediately at depth two. Keep this
      // pre-delivery fork at depth one until the new canonical chain is ready.
      fixture.state.tip=strict && scenario!=='pending'?100:101
      if (strict) {
        const {tx}=fixture
        assert.equal(tx.contract_call.contract_id,deployment.contract)
        const log=tx.events[0].contract_log
        if (scenario==='pending' || scenario==='fast-byos') {
          log.value.hex=executeStrict(data.q,data.bytes)
          t.diagnostic('Clarity V'+deployment.version+' · signed arguments, G1 consumption, 125 sats, replay rejected')
        }
        const event=Cl.deserialize(log.value.hex).value
        const read=async (writer,sender,fn,[key])=>{
          assert.equal(fn,'get-consumption')
          assert.equal(sender,data.q.payer)
          assert.equal(Cl.serialize(key),Cl.serialize(event.key))
          return Cl.some(event.consumption)
        }
        assert.equal((await consumption(data.q,100,read)).Q,commitment(data.q))
        await assert.rejects(consumption(data.q,101,read),/CONSUMPTION_MISMATCH/)
        await assert.rejects(consumption(data.q,100,async()=>Cl.none()),/CONSUMPTION_MISMATCH/)
        for (const [obj,name,bad] of [[log,'contract_id',deployment.contract],[log.value,'hex','0x03'],
          [tx.contract_call,'function_name','transfer'],[tx.events[1].asset,'amount','1']]) {
          const saved=obj[name];obj[name]=bad
          assert.equal((await fixture.tick()).error,'INVALID_STRICT_EVIDENCE')
          obj[name]=saved
        }
        const beforeFork=await fixture.tick()
        assert.equal(beforeFork.settlement,scenario==='pending'?'confirmed':'included')
        assert.equal(beforeFork.canResume,scenario==='pending')
        fixture.state.fork=100
        assert.equal((await fixture.tick()).error,'REORG')
        assert.equal((await fixture.status()).canResume,false)
        fixture.state.fork=Infinity
        fixture.state.tip=101
        if (scenario==='pending') data.blocked=true // retirement after inclusion
      }
      const status=await fixture.tick()
      assert.equal(status.settlement,'confirmed')
      if (strict) assert.equal(status.settlementContract,deployment.contract)
    }
    const client=routeX402({origin,wallet,store,network:'testnet',operatorId:operator,merchantId,
      resources:{'/daily':{resource:'daily',version:1,...(strict?
        {mode:'strict',settlement:deployment,currentHeight:async()=>98}:{mode:'standard'}),payee,depth:2,sponsors:{[mode]:sponsor}}},
      async transport(target,init) {
        try {
          const h=init.headers,op=h['tollguard-operation']
          calls.push(op)
          if (op==='pay') {
            payment=h['payment-signature']
            const msg=decodePaymentSignatureHeader(payment)
            PaymentPayloadV2Schema.parse(msg)
            assert.equal(encodePaymentSignatureHeader(msg),payment)
            assert.equal(msg.accepted.extra.paymentFlow,'upfront')
            sizes.signature=payment.length
            const secret=journal(store).read(operationId).purchase.secret
            key=createPrivateKey({key:Buffer.from(secret,'base64'),type:'pkcs8',format:'der'})
            const bytes=Buffer.from(msg.payload.transaction,'base64')
            const offset=bytes.indexOf(Buffer.from(strict?msg.accepted.extra.tollguard.signature:msg.accepted.extra.tollguard.Q,'hex'))
            assert.ok(offset>=0)
            bytes[offset]^=1
            msg.payload.transaction=bytes.toString('base64')
            const invalid=await proof('pay',encodePaymentSignatureHeader(msg))
            assert.equal((await fetch(other+'/daily',{headers:invalid})).status,400)
            assert.equal(await row(data.q.payId),undefined)
          }
          const pending=fetch((op==='resume'?other:host)+target.slice(origin.length),init)
          if (op==='pay' && scenario!=='pending') {
            await confirm()
            if (scenario==='race') competing=await Promise.all(Array.from({length:31},async (_,i)=>
              fetch((i%2?host:other)+'/daily',{headers:await proof()})))
          }
          const r=await pending
          assert.equal(r.headers.get('cache-control'),'private, no-store')
          for (const field of ['Payment-Signature','Tollguard-Purchase-Id','Tollguard-Resume','Tollguard-Payer',
            'Tollguard-Delivery-Key','Tollguard-Merchant','Tollguard-Operation','Authorization','Cookie'])
            assert.ok(r.headers.get('vary').toLowerCase().split(/, */).includes(field.toLowerCase()),field)
          assert.match(r.headers.get('vary'),/accept-encoding/i)
          if (op==='quote') {
            quote=h
            const raw=r.headers.get('payment-required')
            assert.equal(r.status,402)
            sizes.required=raw.length
            PaymentRequiredV2Schema.parse(decodePaymentRequiredHeader(raw))
            data.q=decodePaymentRequiredHeader(raw).accepts[0].extra.tollguard.terms
            if (strict) {
              assert.equal(data.q.settlement.expiryHeight,122)
              const fresh=async()=>signGet(url,'quote',{'tollguard-merchant':merchantId,
                'tollguard-purchase-id':data.q.purchaseId,'tollguard-payer':data.q.payer},
                createPrivateKey({key:Buffer.from(journal(store).read(operationId).purchase.secret,'base64'),
                  type:'pkcs8',format:'der'}))
              if (scenario==='pending') {
                const managed=getAddressFromPrivateKey(randomPrivateKey(),'testnet')
                admin(`UPDATE resource_policies SET strict_deployment='${JSON.stringify(ctx.writers[1])}',
                  sponsorship='managed',sponsor='${managed}' WHERE operator_id='${operator}'`)
                const again=await fetch(other+'/daily',{headers:await fresh()})
                assert.equal(again.headers.get('payment-required'),raw)
                const next=await newQuote(host,merchantId)
                assert.equal(next.sponsor,managed)
                assert.equal(next.sponsorship,'managed')
                assert.equal(next.settlement.contract,ctx.writers[1].contract)
                assert.notEqual(next.payId,data.q.payId)
                ctx.rotate(ctx.writers[0])
                assert.equal((await newQuote(host,merchantId)).settlement.contract,ctx.writers[0].contract)
                ctx.rotate(ctx.writers[1])
                t.diagnostic('X14 · new V2 Managed, rollback V1, pending V1 BYOS unchanged')
              }
            }
            assert.equal((await fetch(other+'/daily',{headers:quote})).status,400)
            assert.equal((await fetch(other+'/v1/payments/'+data.q.payId)).status,404)
          }
          if (op==='pay' || op==='resume') winner=r.clone()
          return new Response(r.body,{status:r.status,headers:r.headers})
        } catch(e) {fail=e;throw e}
      }},{urls:['https://legacy.example/route'],fetch:async path=>{legacy++;return new Response(path)}})
    assert.equal(await (await client.get('https://legacy.example/route')).text(),'https://legacy.example/route')
    await assert.rejects(client.get(origin+'/%64aily'),/AMBIGUOUS_TARGET/)
    let result=await client.get(url,{operationId,maxSats:125n})
    if (fail) throw fail
    if (scenario==='pending') {
      assert.equal(result.status,'pending')
      assert.equal(winner.status,202)
      assert.equal(winner.headers.get('location'),'/v1/payments/'+data.q.payId)
      assert.equal(executions,0)
      await confirm()
      await delay(result.retryAfterMs+15)
      result=await client.resume(operationId)
      if (fail) throw fail
    }
    if (competing) {
      const results=[winner,...competing]
      assert.equal(results.filter(r=>r.status===409).length,31)
      for (const r of results.filter(r=>r.status===409)) {
        assert.equal(r.headers.has('payment-response'),false)
        assert.equal((await r.json()).error,'PAYMENT_REPLAY')
      }
      winner=results.find(r=>r.status===200)
      assert.ok(winner)
      t.diagnostic('32 requests across Express and Hono · 1 success, 31 conflicts')
    } else {
      assert.equal(result.status,'delivered',result.code)
      assert.equal(await result.response.text(),'paid')
    }
    const receipt=winner.headers.get('payment-response')
    sizes.receipt=receipt.length
    assert.equal(decodePaymentResponseHeader(receipt).transaction,data.txId)
    assert.match(winner.headers.get('vary'),/Origin/i)
    assert.equal(winner.headers.get('cache-control'),'private, no-store')
    assert.equal((await fetch(host+'/daily',{headers:await proof('pay')})).status,409)
    assert.equal((await fetch(other+'/daily',{headers:await proof()})).status,409)
    assert.deepEqual(calls,scenario==='pending'?['quote','pay','status','resume']:['quote','pay'])
    assert.deepEqual([executions,signatures,data.broadcasts,legacy],[1,1,1,1])
    t.diagnostic('x402/core 2.34.0 · header bytes '+JSON.stringify(sizes)+' · 1 signature, 1 broadcast, 1 execution')
  })
}

async function newQuote(host,merchantId) {
  const proof=await signGet(origin+'/daily','quote',{'tollguard-merchant':merchantId,
    'tollguard-purchase-id':id(),'tollguard-payer':getAddressFromPrivateKey(randomPrivateKey(),'testnet')},
    generateKeyPairSync('ed25519').privateKey)
  const response=await fetch(host+'/daily',{headers:proof})
  assert.equal(response.status,402)
  return decodePaymentRequiredHeader(response.headers.get('payment-required')).accepts[0].extra.tollguard.terms
}

test('M08 · U13 pinned guard RPC, fork, sealed or paused guard, consumed K and expiry margin',async()=>{
  const intent={operatorId:id(),merchantId:id(),payId:id(),payer:payee}
  const writer={contract:payee+'.settlement-v1',guard:payee+'.replay-guard',generation:7,
    issuerKeyId:id(),version:1}
  const head=id(),parent=id(),hash=id()
  let fault='',calls=0
  const chain=testnetNode('https://node.example',false,async(url,init)=>{
    const {pathname,searchParams}=new URL(url)
    if (pathname==='/v2/info') {
      calls++
      return Response.json({network_id:testnet.chainId,stacks_tip:hash,stacks_tip_height:100})
    }
    if (pathname==='/extended/v2/blocks/100') return Response.json({
      hash:'0x'+hash,canonical:true,height:100,index_block_hash:'0x'+(fault==='fork'&&calls>1?id():head),
      parent_index_block_hash:'0x'+parent,block_time:Math.floor(Date.now()/1000)-(fault==='stale'?180:0)})
    assert.equal(init.method,'POST')
    const fn=pathname.split('/').at(-1)
    const index=searchParams.get('tip')
    assert.ok(index===head||index===parent)
    const args=JSON.parse(init.body).arguments
    if (fn==='get-status') return Response.json({okay:true,result:'0x'+Cl.serialize(Cl.tuple({
      operator:Cl.bufferFromHex(fault==='domain'?id():intent.operatorId),paused:Cl.bool(fault==='pause'),
      successor:fault==='seal'?Cl.some(Cl.principal(writer.guard)):Cl.none()}))})
    if (fn==='get-consumption') return Response.json({okay:true,result:fault==='used'?'0x0a03':'0x09'})
    assert.equal(fn,'check-writer')
    assert.equal(args[0],'0x'+Cl.serialize(Cl.principal(writer.contract)))
    return Response.json({okay:true,result:(fault==='prior'&&index===parent)||fault==='revoked'?'0x04':'0x0703'})
  })
  assert.equal(await strictHeight(chain,intent,writer,104),100)
  await assert.rejects(strictHeight(chain,intent,writer,103),/STRICT_MARGIN/)
  for (fault of ['fork','domain','pause','seal','used','prior','revoked','stale']) {
    calls=0
    await assert.rejects(strictHeight(chain,intent,writer,124),/STRICT_UNAVAILABLE|STALE_GUARD/,fault)
  }
})

for (const fault of ['untrusted','revoked-before-sign','revoked-before-send']) {
  test('M08 · fail closed at '+fault,async t=>{
    const ctx=await setup(t,'managed',900n,2,true)
    const {base,credential,merchant:merchantId,store,operator,sponsor,data,writers,work}=ctx
    const host=await merchant(t,'Express',{base,credential,origin,mode:'strict',path:'/daily',
      version:1,resource:'daily',amountSats:125n,waitMs:0},async()=>assert.fail('unexpected delivery'))
    const payer=randomPrivateKey()
    const wallet=stacksWallet({publicKey:privateKeyToPublic(payer),nextNonce:async()=>0n,
      authorize:async signer=>signer.signOrigin(payer)})
    const buyer=createTollguardClient({origin,network:'testnet',wallet,operatorId:operator,merchantId,store,
      resources:{'/daily':{resource:'daily',version:1,payee,depth:2,mode:'strict',settlement:writers[0],
        currentHeight:async()=>98,sponsors:{managed:sponsor}}},
      async transport(url,init){
        const r=await fetch(host+new URL(url).pathname,init)
        return new Response(r.body,{status:r.status,headers:r.headers})
      }})
    const purchase=await buyer.get('/daily',{operationId:id(),maxSats:125n})
    assert.equal(purchase.status,'pending',purchase.code)
    const [offer]=await work`SELECT pay_id FROM offers WHERE terms->>'operatorId'=${operator}`
    if (fault==='untrusted') ctx.policy.writers=[]
    else data.revokeAt=data.guardReads+(fault==='revoked-before-sign'?1:2)
    const job=await ctx.advance(offer.pay_id)
    assert.equal(job.state,fault==='revoked-before-send'?'review':'denied')
    assert.equal(job.error,fault==='untrusted'?'SPONSOR_POLICY':'STRICT_UNAVAILABLE')
    assert.equal(data.broadcasts,0)
    assert.equal(Boolean(job.signed_box),fault==='revoked-before-send')
  })
}

test('M09.1 · preflight releases a single-connection pool and checks revoked routes again',async t=>{
  const {buy,chain,db,data,actor,row}=await setup(t,'managed',900n,2,false,1)
  const sponsor=chain.sponsor
  chain.sponsor=async()=>{
    await db`SELECT 1`
    data.borrowed=true
    admin(`UPDATE sponsor_routes SET enabled=false WHERE credential_hash='${actor}'`)
    return sponsor()
  }
  const outcome=await buy()
  assert.equal(data.borrowed,true)
  assert.equal(outcome.error,'SPONSOR_POLICY')
  assert.equal(await row(data.q.payId),undefined)
  assert.equal((await outcome.submit()).status,400)
  assert.equal(data.signs,0)
})

test('M09.1 · Strict RPC holds no connection, refuses changed policy and consumes quote proof',async t=>{
  const {base,auth,db,chain,merchant,rotate,writers,data}=await setup(t,'managed',900n,2,true,1)
  const url=origin+'/daily'
  const purchaseId=id()
  const key=generateKeyPairSync('ed25519').privateKey
  const headers={'tollguard-merchant':merchant,'tollguard-purchase-id':purchaseId,
    'tollguard-payer':getAddressFromPrivateKey(randomPrivateKey(),'testnet')}
  const proof=()=>signGet(url,'quote',headers,key)
  const send=h=>fetch(base+'/buyer/offers',{method:'POST',headers:{...auth,...h},
    body:JSON.stringify({url,resource:'daily',mode:'strict'})})
  const original=chain.strict
  chain.strict=async(...args)=>{
    await db`SELECT 1`
    rotate(writers[1])
    return original(...args)
  }
  const h=await proof()
  assert.equal((await (await send(h)).json()).error,'POLICY_MISMATCH')
  assert.equal((await (await send(h)).json()).error,'INVALID_PROOF')
  assert.equal(data.guardReads,1)
  chain.strict=async()=>{throw Error('offline')}
  const retry=await proof()
  assert.equal((await (await send(retry)).json()).error,'STRICT_UNAVAILABLE')
  assert.equal((await (await send(retry)).json()).error,'INVALID_PROOF')
  chain.strict=original
  const results=await Promise.all(Array.from({length:4},async()=> (await send(await proof())).json()))
  assert.equal(new Set(results.map(r=>r.terms.payId)).size,1)
  assert.equal(results[0].terms.settlement.version,2)
})

test('M09.1 · reconciliation quarantines recovered signatures and requires confirmation plus consumed nonce',async t=>{
  const {data,buy,advance,reconcile,row,restart,jobs,remote}=await setup(t,'byos')
  await assert.rejects(reconcile(),/ATTEMPT_REQUIRED/)
  const {payId}=await buy()
  data.dropSign=true
  const pending=await advance(payId)
  assert.equal(pending.state,'signing')
  restart()
  const {attempt_id:attempt}=pending
  data.txId=deserializeTransaction((await remote.lookup(data.order)).bytes).txid()
  await reconcile(attempt)
  const held=await row(payId)
  assert.equal(held.state,'review')
  assert.ok(held.tx_id)
  assert.equal(data.txId,held.tx_id)
  assert.equal((await buy()).error,'SPONSOR_BUSY')
  t.mock.timers.enable({apis:['Date'],now:(data.order.terms.expires+5)*1000})
  await reconcile(attempt)
  assert.equal((await jobs.status(attempt)).state,'review')
  t.mock.timers.reset()
  data.seen='included'
  await reconcile(attempt)
  assert.equal((await jobs.status(attempt)).state,'review')
  data.nonce++
  await reconcile(attempt)
  assert.equal((await jobs.status(attempt)).state,'spent')
  assert.equal(await reconcile(attempt),false)
  assert.equal(data.signs,1)
  assert.equal(data.broadcasts,0)
  assert.equal((await buy()).code,202)
})

test('M09.1 · missing signature stays pending until expiry and terminal refusal is durable',async t=>{
  const {buy,data,advance,reconcile,row,remote,restart,reconcileCli}=await setup(t,'managed')
  data.beforeSign=true
  const {payId}=await buy()
  const {attempt_id:attempt}=await advance(payId)
  await reconcile(attempt)
  assert.equal((await row(payId)).state,'signing')
  t.mock.timers.enable({apis:['Date'],now:(data.q.expires+2)*1000})
  await reconcile(attempt)
  assert.equal((await row(payId)).state,'denied')
  restart()
  assert.deepEqual(await remote.lookup(data.order),{state:'denied',code:'QUOTE_EXPIRED'})
  const cli=reconcileCli(attempt)
  assert.equal(cli.claimed,false)
  assert.equal(cli.state,'denied')
  assert.equal(cli.broadcast,false)
  assert.equal(cli.origin_box,undefined)
  assert.equal(data.broadcasts,0)
})

test('M09.1 · lost broadcast can be reconciled without resending',async t=>{
  const {data,buy,advance,reconcile,row}=await setup(t,'managed')
  data.dropBroadcast=true
  const {payId}=await buy()
  const pending=await advance(payId)
  assert.equal(pending.state,'broadcasting')
  await reconcile(pending.attempt_id)
  assert.equal((await row(payId)).state,'broadcasting')
  data.seen='included';data.nonce++
  await reconcile(pending.attempt_id)
  assert.equal((await row(payId)).state,'spent')
  assert.equal(data.broadcasts,1)
  assert.equal(data.signs,1)
})


import { DatabaseSync } from 'node:sqlite'
import { fingerprint } from '@tollguard/sponsorship'

test('M09.1 · interrupted local reservation closes only after expiry and does not reuse an emitted signature',async t=>{
  const {buy,data,advance,reconcile,row,dir,remote}=await setup(t,'byos')
  data.beforeSign=true
  const {payId}=await buy()
  const {attempt_id:attempt}=await advance(payId)
  const db=new DatabaseSync(join(dir,'authority.sqlite'))
  try {
    db.prepare("INSERT INTO orders(id,digest,state,nonce,fee) VALUES (?,?,'signing','7','300')")
      .run(attempt,fingerprint(data.order))
    await reconcile(attempt)
    assert.equal((await remote.lookup(data.order)).state,'signing')
    t.mock.timers.enable({apis:['Date'],now:(data.q.expires+2)*1000})
    await reconcile(attempt)
    assert.equal((await row(payId)).error,'QUOTE_EXPIRED')
    assert.equal(db.prepare('SELECT nonce FROM orders WHERE id=?').get(attempt).nonce,null)
    data.beforeSign=false
    assert.equal((await remote.sign(data.order)).state,'denied')
    assert.equal(data.broadcasts,0)
  } finally { db.close() }
})

import { registerCutover } from './m10-cutover.mjs'
registerCutover({setup,merchant,sqlFor,origin,payee,chainFixture})

import { registerProxyTests } from './m10-proxy.mjs'
if (process.env.M10_TARGET) registerProxyTests({setup,merchant,chainFixture,origin,payee})

import { database } from '../../../packages/storage/dist/config.js'
import { readdirSync } from 'node:fs'

test('M10 recovery · isolated rollback, unavailable storage and replay after reconciliation',async t=>{
  const {state,tick,deliver,payId,operator,base,executions,data}=await watching(t)
  state.tip=101
  assert.equal((await tick()).canResume,true)
  const name='m10_'+id().slice(0,16)
  const restore=input=>execFileSync('docker',['compose','exec','-T','postgres','psql','-XAtq',
    '-U','postgres','-d',name,'-v','ON_ERROR_STOP=1'],{input,encoding:'utf8'}).trim()
  const dump=(table,filter)=>'COPY '+table+' FROM STDIN;\n'+
    admin('COPY (SELECT * FROM '+table+' WHERE '+filter+') TO STDOUT;')+'\n\\.\n'
  const payment="pay_id='"+payId+"'"
  const tenant="operator_id='"+operator+"'"
  // Quiescent synthetic operator. Never export another tenant or the pilot database.
  const snapshot=admin(`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
    ${['access_grants','resource_policies','offers','sponsor_routes','sponsor_attempts','payment_history','payment_views','deliveries']
      .map((table,i)=>`SELECT 'COPY ${table} FROM STDIN;';
        COPY (SELECT * FROM ${table} WHERE ${i<4?tenant:payment}) TO STDOUT;
        SELECT '\\.';`).join('\n')}
    COMMIT;`)
  const cut=Date.now()
  assert.equal((await deliver()).status,200)
  const lostWindowMs=Date.now()-cut
  const start=Date.now()
  admin('CREATE DATABASE '+name+' WITH ALLOW_CONNECTIONS false;')
  let pool
  try {
    admin(`REVOKE CONNECT ON DATABASE ${name} FROM PUBLIC; ALTER DATABASE ${name} ALLOW_CONNECTIONS true;`)
    const dir='packages/storage/migrations'
    restore(readdirSync(dir).filter(f=>f.endsWith('.sql')).sort().map(f=>readFileSync(join(dir,f),'utf8')).join('\n')+
      '\nBEGIN; ALTER TABLE sponsor_attempts DISABLE TRIGGER reserve_attempt;\n'+snapshot+
      '\nALTER TABLE sponsor_attempts ENABLE TRIGGER reserve_attempt; COMMIT;')
    assert.equal(restore('SELECT count(*) FROM deliveries'),'0')
    assert.equal(restore("SELECT has_database_privilege('tollguard_app',current_database(),'CONNECT')"),'f')
    pool=database('app',read('pg-app'),1,{TOLLGUARD_PG_DATABASE:name})
    const replica='http://'+await listen(t,facilitator(repository(pool)))+new URL(base).pathname
    const blocked=await deliver(replica)
    assert.equal(blocked.status,503)
    assert.equal(executions(),1)
    const delta=dump('deliveries',payment)
    restore('BEGIN;\n'+delta+'COMMIT;')
    assert.equal(restore(`SELECT count(*) FROM deliveries d JOIN sponsor_attempts a USING(pay_id,tx_id)
      JOIN payment_views v USING(pay_id,tx_id) WHERE d.outcome='served' AND d.tx_id='${data.txId}'`),'1')
    restore('GRANT CONNECT ON DATABASE '+name+' TO tollguard_app')
    const replay=await deliver(replica)
    assert.equal(replay.status,409)
    assert.equal((await replay.json()).error,'PAYMENT_REPLAY')
    assert.equal(executions(),1)
    t.diagnostic(JSON.stringify({lostWindowMs,recoveryMs:Date.now()-start,blocked:blocked.status,
      replay:replay.status,executions:executions(),broadcasts:data.broadcasts}))
  } finally {
    await pool?.end()
    admin('DROP DATABASE '+name)
    t.diagnostic('isolated database removed')
  }
})
