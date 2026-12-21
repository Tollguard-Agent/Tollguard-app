import test from 'node:test'
import assert from 'node:assert/strict'
import { hash, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync,statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { fork } from 'node:child_process'
import {
  privateKeyToPublic, randomPrivateKey,
  signMessageHashRsv, getAddressFromPrivateKey,
} from '@stacks/transactions'
import { deliveryHash, paymentOption, verifyGet, verifyPaymentBytes } from '@tollguard-stacks/protocol'
import { createTollguardClient, openPurchaseStore, requestHash, stacksWallet } from '@tollguard-stacks/sdk/buyer'
import { quote } from '../../protocol/test/fixture.mjs'

const encode = obj => Buffer.from(JSON.stringify(obj)).toString('base64')
const url = 'https://reports.example/daily'
const origin = new URL(url).origin
const options = {operationId:'private-job-reference',maxSats:250n}
const txId = 'ab'.repeat(32)
const network = 'stacks:2147483648'

function setup(t, mode='standard', sponsorship='managed') {
  const dir = mkdtempSync(join(tmpdir(),'tg-buyer-'))
  const storage = {path:join(dir,'orders.sqlite'),key:randomBytes(32),agentId:'worker-1'}
  const handles = []
  function open(create=false) {
    const store = openPurchaseStore({...storage,create})
    handles.push(store)
    return store
  }
  t.after(()=>{for (const store of handles) store.close(); rmSync(dir,{recursive:true,force:true})})
  const payerKey = randomPrivateKey(), issuer = randomPrivateKey()
  const q = quote(mode,sponsorship)
  q.payer = getAddressFromPrivateKey(payerKey,'testnet')
  q.resourceHash = hash('sha256','daily:1')
  q.requestHash = requestHash(url)
  const policy = {mode,resource:'daily',version:1,depth:2,payee:q.payee,sponsors:{[sponsorship]:q.sponsor}}
  if (q.settlement) {
    q.settlement.issuerKeyId = hash('sha256',Buffer.from(privateKeyToPublic(issuer),'hex'))
    const {expiryHeight,...deployment} = q.settlement
    policy.settlement = deployment
    policy.currentHeight = async()=>10000
  }
  const state = {signs:0,ops:[],keys:[],nonces:new Set(),delayed:false,deliveries:0}
  const wallet = stacksWallet({
    publicKey:privateKeyToPublic(payerKey),
    nextNonce:async()=>3n,
    async authorize(signer) {
      state.signs++
      signer.signOrigin(payerKey)
    },
  })
  const config = {origin,network:'testnet',merchantId:q.merchantId,operatorId:q.operatorId,wallet,
    resources:{'/daily':policy},store:open(true),transport}
  const make = (changes={})=>createTollguardClient({...config,...changes})
  const statusPath = '/v1/payments/'+q.payId
  const outcome = {payId:q.payId,mode,network,delivery:'ungranted',quote:'admitted',
    settlement:'confirmed',confirmations:{observed:2,required:2},canResume:true,txId,
    settlementContract:q.settlement?.contract, writerGeneration:String(q.settlement?.generation),
    version:q.settlement?.version,guard:q.settlement?.guard,issuerKeyId:q.settlement?.issuerKeyId,
    expiryHeight:q.settlement?.expiryHeight}
  async function transport(target,init) {
    const h = init.headers
    const op = h['tollguard-operation']
    state.ops.push(op)
    state.keys.push(h['tollguard-delivery-key'])
    assert.equal(target,op==='status'?origin+statusPath:url)
    assert.equal(init.redirect,'error')
    assert.equal(init.credentials,'omit')
    assert.equal(h.authorization,undefined)
    assert.equal(JSON.stringify(h).includes(options.operationId),false)
    if (op==='quote') {
      q.purchaseId = h['tollguard-purchase-id']
      q.deliveryHash = deliveryHash(h['tollguard-delivery-key'])
      q.issued = Math.floor(Date.now()/1000)
      q.expires = q.issued+120
    }
    assert.equal(h['tollguard-purchase-id'],q.purchaseId)
    await verifyGet(target,op,h,q.deliveryHash,async (_,nonce)=>{
      if (state.nonces.has(nonce)) return false
      state.nonces.add(nonce)
      return true
    })
    if (op==='quote') {
      const {commitment} = await import('@tollguard-stacks/protocol')
      state.signature = q.settlement ? signMessageHashRsv({privateKey:issuer,messageHash:commitment(q)}) : undefined
      const message = {x402Version:2,resource:{url},accepts:[structuredClone(paymentOption(q,state.signature))]}
      state.mutate?.(message)
      return new Response(null,{status:402,headers:{'payment-required':encode(message)}})
    }
    if (op==='status') return Response.json(outcome)
    if (op==='pay') {
      const envelope = JSON.parse(Buffer.from(h['payment-signature'],'base64'))
      assert.deepEqual(envelope.accepted,paymentOption(q,state.signature))
      await verifyPaymentBytes(Buffer.from(envelope.payload.transaction,'base64'),q,wallet.publicKey,3n,state.signature)
      if (state.error) return state.error()
      if (state.delayed) return Response.json({payId:q.payId},{status:202,headers:{
        location:state.location??statusPath,'retry-after':'2'}})
    } else {
      assert.equal(op,'resume')
      assert.equal(h['tollguard-resume'],q.payId)
      assert.equal(h['payment-signature'],undefined)
    }
    state.deliveries++
    return new Response('report',{headers:{'payment-response':encode({
      success:true,transaction:txId,payer:q.payer,network,amount:q.amount,...state.receipt,
    })}})
  }
  return {q,config,state,storage,open,make,policy,outcome,wallet,transport}
}

for (const mode of ['standard','strict']) for (const sponsor of ['managed','byos']) {
  test('P13 signed GET and wallet, no buyer API key · '+mode+' '+sponsor, async t=>{
    const {state,make,storage,open,q} = setup(t,mode,sponsor)
    const result = await make().get('/daily',options)
    assert.equal(result.status,'delivered',result.code)
    assert.equal(await result.response.text(),'report')
    assert.deepEqual(state.ops,['quote','pay'])
    assert.equal(state.nonces.size,2)
    assert.equal(new Set(state.keys).size,1)
    assert.equal(statSync(storage.path).mode & 0o777,0o600)
    for (const value of [q.purchaseId,q.payId,options.operationId,state.keys[0]])
      assert.equal(readFileSync(storage.path).includes(value),false)
    assert.equal((await make({store:open()}).resume(options.operationId)).code,'ALREADY_DELIVERED')
    assert.equal(state.signs,1)
  })
}

test('X04 X14 202 survives restart and policy changes, respects Retry-After and original target',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1800000000000})
  const {config,state,open,make,outcome} = setup(t,'strict','byos')
  state.delayed = true
  const first = await make().get('/daily',options)
  assert.equal(first.status,'pending')
  config.store.close()
  const client = make({store:open(),resources:{}})
  assert.equal((await client.resume(options.operationId)).status,'pending')
  assert.deepEqual(state.ops,['quote','pay'])
  t.mock.timers.tick(2001)
  const confirmed = {...outcome}
  Object.assign(outcome,{settlement:'included',canResume:false})
  assert.equal((await client.resume(options.operationId)).status,'pending')
  Object.assign(outcome,confirmed)
  t.mock.timers.tick(150000)
  const done = await client.resume(options.operationId)
  assert.equal(done.status,'delivered',done.code)
  assert.deepEqual(state.ops,['quote','pay','status','status','resume'])
  assert.equal(state.nonces.size,5)
  assert.equal(new Set(state.keys).size,1)
  assert.equal(state.signs,1)
})

test('P15 distinct operation keys even with the same payer',async t=>{
  const {make,state} = setup(t)
  const client = make()
  for (const operationId of ['a','b']) assert.equal((await client.get('/daily',{...options,operationId})).status,'delivered')
  assert.equal(new Set(state.keys).size,2)
})

test('P18 X08 lost key, wrong agent, closed journal, corrupted record fail closed',async t=>{
  const {make,state,storage,config,open} = setup(t)
  state.delayed = true
  await make().get('/daily',options)
  config.store.close()
  assert.throws(()=>openPurchaseStore({...storage,key:randomBytes(32)}),/STORE_UNREADABLE/)
  assert.throws(()=>openPurchaseStore({...storage,agentId:'other'}),/STORE_UNREADABLE/)
  assert.throws(()=>openPurchaseStore({...storage,create:true}),/EEXIST/)
  assert.equal((await make().get('/daily',options)).status,'review')
  const db = new DatabaseSync(storage.path)
  db.exec('UPDATE purchases SET data=randomblob(80) WHERE revision>1')
  db.close()
  assert.equal((await make({store:open()}).resume(options.operationId)).status,'review')
  assert.equal(state.signs,1)
})

test('X05 ambiguous paid response recovers via status, never resends payment',async t=>{
  const {state,make} = setup(t)
  state.error = ()=>{throw Error('connection lost')}
  assert.equal((await make().get('/daily',options)).status,'review')
  assert.equal((await make().get('/daily',options)).status,'delivered')
  assert.deepEqual(state.ops,['quote','pay','status','resume'])
  assert.equal(state.signs,1)
})

test('X05 served without receipt and untrusted Location never release or repay',async t=>{
  const {state,make,outcome} = setup(t)
  state.delayed = true
  state.location = 'https://other.example/v1/payments/1'
  assert.equal((await make().get('/daily',options)).code,'INVALID_CONTINUATION')
  outcome.delivery = 'served'
  assert.equal((await make().resume(options.operationId)).code,'DELIVERY_UNCERTAIN')
  assert.deepEqual(state.ops,['quote','pay','status'])
})

test('X15 invalid wallet output and interrupted signing cannot lead to another signature',async t=>{
  const {state,make,wallet} = setup(t)
  wallet.signOrigin = async bytes=>{state.signs++; return bytes}
  assert.equal((await make().get('/daily',options)).code,'WALLET_MISMATCH')
  assert.equal((await make().get('/daily',options)).code,'SIGNATURE_UNCERTAIN')
  wallet.signOrigin = async()=>{state.signs++; throw Error('wallet disconnected')}
  const other = {...options,operationId:'other'}
  assert.equal((await make().get('/daily',other)).status,'review')
  assert.equal((await make().resume('other')).code,'SIGNATURE_UNCERTAIN')
  assert.equal(state.signs,2)
  assert.deepEqual(state.ops,['quote','quote'])
})

test('X03 X11 binding, price, wallet and deployment checks run before signing',async t=>{
  const {state,make,policy,wallet} = setup(t,'strict')
  const client = make()
  wallet.capability = 'broadcast'
  assert.equal((await client.get('/daily',options)).code,'WALLET_UNSUPPORTED')
  wallet.capability = 'sponsored-origin-only'
  assert.equal((await client.get('/daily',{...options,maxSats:1n})).code,'LIMIT_EXCEEDED')
  assert.equal((await client.get('/daily',options)).code,'OPERATION_CONFLICT')
  const mutations = [
    a=>a.extra.tollguard.sponsorship.mode='self-paid',a=>a.extra.tollguard.terms.sponsor='unknown',
    a=>a.extra.tollguard.terms.deliveryHash='00'.repeat(32),a=>a.extra.tollguard.terms.payer='someone',
    a=>a.extra.tollguard.terms.requestHash='ff'.repeat(32),a=>a.asset='other',a=>a.amount='1',
    a=>a.network='other',a=>a.extra.tollguard.terms.mode='standard',
  ]
  for (const [i,mutate] of mutations.entries()) {
    state.mutate = msg=>mutate(msg.accepts[0])
    assert.equal((await client.get('/daily',{...options,operationId:String(i)})).status,'rejected')
  }
  state.mutate = undefined
  policy.settlement.generation++
  assert.equal((await client.get('/daily',{...options,operationId:'changed'})).code,'DEPLOYMENT_MISMATCH')
  assert.equal(state.signs,0)
})

test('X08 two Node processes racing a recovered 402 invoke the wallet once', {timeout:30000}, async t=>{
  const {make,state,config,storage,wallet,transport} = setup(t)
  // Persist the key but lose the very first 402 before any origin signature.
  await make({transport:async()=>{throw Error('offline')}}).get('/daily',options)
  config.store.close()
  const waiting = []
  const {store,transport:unused,wallet:local,...settings} = config
  function launch() {
    const child = fork(new URL('./agent.mjs',import.meta.url),[],{serialization:'advanced'})
    t.after(()=>{if (child.exitCode===null) child.kill()})
    return new Promise((resolve,reject)=>{
      child.once('error',reject)
      child.once('exit',code=>{if (code!==0) reject(Error('agent failed'))})
      child.on('message',async msg=>{
        try {
          if (msg.kind==='result') return resolve(msg.status)
          if (msg.kind==='wallet') return child.send(await wallet.signOrigin(msg.bytes))
          const response = await transport(msg.url,msg.init)
          const reply = {status:response.status,headers:Object.fromEntries(response.headers),body:await response.text()}
          if (response.status===402) {
            waiting.push(()=>child.send(reply))
            if (waiting.length===2) waiting.forEach(send=>send())
          } else child.send(reply)
        } catch (error) { reject(error) }
      })
      child.send({settings,storage,options,publicKey:wallet.publicKey})
    })
  }
  assert.deepEqual((await Promise.all([launch(),launch()])).sort(),['delivered','pending'])
  assert.equal(state.signs,1)
  assert.equal(state.deliveries,1)
  assert.equal(new Set(state.keys).size,1)
})

test('X16 a new process keeps a closed operation after the retention period', async t=>{
  t.mock.timers.enable({apis:['Date'],now:1800000000000})
  const {make,storage,open,config,state} = setup(t)
  assert.equal((await make().get('/daily',options)).status,'delivered')
  config.store.close()
  t.mock.timers.tick(7*86400000+1)
  assert.equal((await make({store:open()}).get('/daily',options)).code,'ALREADY_DELIVERED')
  const db = new DatabaseSync(storage.path)
  assert.equal(db.prepare('SELECT count(*) n FROM purchases WHERE erase_at IS NOT NULL').get().n,0)
  db.close()
  assert.equal(state.signs,1)
})

test('bad receipt or stale status never delivers the body', async t=>{
  const {make,state,outcome} = setup(t)
  state.receipt = {amount:'126'}
  assert.equal((await make().get('/daily',options)).code,'INVALID_RECEIPT')
  outcome.confirmations.observed = 1
  assert.equal((await make().resume(options.operationId)).code,'SETTLEMENT_UNCERTAIN')
  outcome.payId = 'ee'.repeat(32)
  assert.equal((await make().resume(options.operationId)).code,'STATUS_MISMATCH')
  assert.equal(state.signs,1)
  assert.equal(state.ops.includes('resume'),false)
})

test('T11 payment errors and 402 loops never generate a second origin',async t=>{
  for (const code of [402,409,422,503]) {
    const {state,make,outcome} = setup(t)
    state.error = ()=>Response.json({error:code===422?'PAYER_INSUFFICIENT_SBTC':'SPONSOR_INSUFFICIENT_STX'},{status:code})
    const client = make()
    const result = await client.get('/daily',options)
    assert.equal(result.status,'review')
    if (code === 422) assert.equal(result.code,'PAYER_INSUFFICIENT_SBTC')
    if (code === 503) assert.equal(result.code,'SPONSOR_INSUFFICIENT_STX')
    outcome.delivery = 'uncertain'
    assert.equal((await client.resume(options.operationId)).status,'review')
    assert.deepEqual(state.ops,['quote','pay','status'])
    assert.equal(state.signs,1)
  }
})

test('T13 no implicit provisioning, no signature on missing store or unknown purchase',async t=>{
  const {state,make,storage,config} = setup(t)
  assert.throws(()=>openPurchaseStore({...storage,path:storage.path+'.missing'}))
  assert.equal((await make().resume('unknown')).code,'UNKNOWN_OPERATION')
  config.store.close()
  assert.equal((await make().get('/daily',options)).status,'review')
  assert.equal(state.signs,0)
  assert.deepEqual(state.ops,[])
})

test('P07 concurrent continuations claim the same delivery only once',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1800000000000})
  const {state,make,open} = setup(t)
  state.delayed = true
  const client = make()
  await client.get('/daily',options)
  t.mock.timers.tick(2001)
  const tries = await Promise.all([client,make({store:open()})].map(c=>c.resume(options.operationId)))
  assert.equal(tries.filter(r=>r.status==='delivered').length,1)
  assert.equal(state.ops.filter(op=>op==='resume').length,1)
  assert.equal(state.signs,1)
})

test('X16 unknown schema cannot be replaced or interpreted as an empty journal',async t=>{
  const {make,storage,config,open,state} = setup(t)
  state.delayed = true
  await make().get('/daily',options)
  config.store.close()
  const db = new DatabaseSync(storage.path)
  db.exec('PRAGMA user_version=2')
  db.close()
  const original = readFileSync(storage.path)
  assert.throws(()=>open(),/STORE_UNREADABLE/)
  assert.deepEqual(readFileSync(storage.path),original)
  assert.equal(state.signs,1)
})

test('wait observes an abort without cancelling or repaying a pending operation',async t=>{
  const {make,state} = setup(t)
  state.delayed = true
  const client = make()
  const result = await client.get('/daily',options)
  const controller = new AbortController()
  controller.abort()
  assert.equal((await client.wait(result.operationId,controller.signal)).status,'pending')
  assert.equal((await client.wait(result.operationId)).status,'delivered')
  assert.equal(state.signs,1)
  assert.deepEqual(state.ops,['quote','pay','status','resume'])
})

test('M04 pending sponsorship refusal preserves the distinct STX failure',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1800000000000})
  const {state,make,outcome}=setup(t)
  state.delayed=true
  Object.assign(outcome,{settlement:'failed',error:'SPONSOR_INSUFFICIENT_STX',canResume:false})
  const client=make()
  assert.equal((await client.get('/daily',options)).status,'pending')
  t.mock.timers.tick(2100)
  assert.equal((await client.resume(options.operationId)).code,'SPONSOR_INSUFFICIENT_STX')
  assert.equal(state.signs,1)
  assert.deepEqual(state.ops,['quote','pay','status'])
})

test('M06 · x402 routing never falls back to a second payer or forwards a proof',async t=>{
  const {routeX402}=await import('@tollguard-stacks/sdk/x402')
  const {config,state}=setup(t)
  const calls=[]
  const legacy={urls:['https://other.example/daily'],fetch:async(...args)=>{
    calls.push(args)
    return new Response('legacy')
  }}
  assert.throws(()=>routeX402(config,{...legacy,urls:[url]}),/OVERLAPPING_ROUTES/)
  const router=routeX402({...config,transport:async()=>new Response(null,{status:402})},legacy)
  assert.equal((await router.get(url,options)).status,'rejected')
  for (const bad of [origin+'/a/../daily',url+'?foo=2',url+'#fragment',origin+'/%64aily',
    'https://untrusted.example/daily','http://other.example/daily']) await assert.rejects(router.get(bad,options))
  assert.equal(state.signs,0)
  assert.equal(calls.length,0)
  assert.equal(await (await router.get(legacy.urls[0])).text(),'legacy')
  assert.deepEqual(calls,[[legacy.urls[0]]])
})

test('M08 · Strict recovery rejects a status from a different guard without paying twice',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1800000000000})
  const {make,state,outcome}=setup(t,'strict')
  const buyer=make()
  state.delayed=true
  assert.equal((await buyer.get('/daily',options)).status,'pending')
  t.mock.timers.tick(2100)
  outcome.guard=outcome.guard+'-other'
  assert.equal((await buyer.resume(options.operationId)).code,'STATUS_MISMATCH')
  assert.deepEqual(state.ops,['quote','pay','status'])
  assert.equal(state.signs,1)
})

for(const mode of ['standard','strict']) test('M11 · isolated status after delivery · '+mode,async t=>{
  t.mock.timers.enable({apis:['Date'],now:1800000000000})
  const {make,state,open,outcome,q}=setup(t,mode)
  const op=options.operationId
  assert.equal((await make().get('/daily',options)).status,'delivered')
  const client=make({store:open()})
  await assert.rejects(client.inspect(q.payId),/UNKNOWN_OPERATION/)
  outcome.delivery='served'
  outcome.secret='never export'
  const receipt=await client.inspect(op)
  assert.equal(receipt.payId,q.payId)
  assert.equal(receipt.delivery,'served')
  assert.equal(receipt.secret,undefined)
  outcome.payId='cd'.repeat(32)
  await assert.rejects(client.inspect(op),/STATUS_MISMATCH/)
  t.mock.timers.tick(8*86400000)
  await assert.rejects(client.inspect(op),/PROOF_EXPIRED/)
  assert.deepEqual(state.ops,['quote','pay','status','status'])
  assert.equal(state.signs,1)
  assert.equal(state.deliveries,1)
})

for(const reason of ['PAYER_DAILY_LIMIT','SIGNING_INTERRUPTED','SPONSOR_DENIED','PAYER_NONCE_MISMATCH','FEE_CHANGED',undefined]){
 test('M14.9 · inspect and resume after 202 then denial · '+reason,async t=>{
  t.mock.timers.enable({apis:['Date'],now:1800000000000})
  const {state,make,outcome}=setup(t)
  state.delayed=true
  const client=make()
  assert.equal((await client.get('/daily',options)).status,'pending')
  Object.assign(outcome,{settlement:'failed',error:reason,canResume:false,txId:undefined,
   broadcast:reason?false:undefined,confirmations:{observed:0,required:2}})
  t.mock.timers.tick(2100)
  const result=await client.inspect(options.operationId)
  assert.equal(result.error,reason)
  assert.equal(result.broadcast,reason?false:undefined)
  assert.equal((await client.resume(options.operationId)).code,reason??'SETTLEMENT_UNCERTAIN')
  assert.equal(state.signs,1)
  assert.deepEqual(state.ops,['quote','pay','status','status'])
 })
}
for(const [status,error] of [[422,'PAYER_NONCE_MISMATCH'],[429,'PAYER_DAILY_LIMIT'],[409,'SPONSOR_BUSY'],[422,'FEE_OUT_OF_RANGE']]){
 test('M14.9 · admission '+error,async t=>{
  const {state,make}=setup(t)
  state.error=()=>Response.json({error},{status})
  assert.equal((await make().get('/daily',options)).code,error)
  assert.equal(state.signs,1)
 })
}

test('M14.10 · wait survives reconciliation and delivers once without another payment',async t=>{
  const {make,state,outcome,transport}=setup(t)
  state.delayed=true
  let polls=0
  const client=make({transport:async(url,init)=>{
    const response=await transport(url,init)
    if(init.headers['tollguard-operation']==='status' && ++polls===1)
      return Response.json({...outcome,settlement:'reconciling',incident:false,canResume:false})
    return response
  }})
  assert.equal((await client.get('/daily',options)).status,'pending')
  assert.equal((await client.wait(options.operationId)).status,'delivered')
  assert.equal((await client.resume(options.operationId)).code,'ALREADY_DELIVERED')
  assert.deepEqual(state.ops,['quote','pay','status','status','resume'])
  assert.equal(state.signs,1)
  assert.equal(state.deliveries,1)
})

test('M14.10 · Strict BYOS persists a retry beyond wait budget across restart',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1800000000000})
  const {config,state,make,open,outcome,transport}=setup(t,'strict','byos')
  state.delayed=true
  const client=make({transport:async(url,init)=>{
    const response=await transport(url,init)
    if(init.headers['tollguard-operation']!=='status')return response
    return Response.json({...outcome,settlement:'reconciling',canResume:false,txId:null},
      {headers:{'retry-after':'150'}})
  }})
  await client.get('/daily',options)
  t.mock.timers.tick(2100)
  const result=await client.wait(options.operationId)
  assert.equal(result.status,'pending')
  assert.equal(result.retryAfterMs,150000)
  config.store.close()
  const next=make({store:open()})
  t.mock.timers.tick(149999)
  assert.equal((await next.resume(options.operationId)).retryAfterMs,1)
  assert.deepEqual(state.ops,['quote','pay','status'])
  t.mock.timers.tick(1)
  assert.equal((await next.resume(options.operationId)).status,'delivered')
  assert.equal(state.signs,1)
  assert.equal(state.deliveries,1)
})

for (const [change,code] of [
  [{incident:true},'SETTLEMENT_UNCERTAIN'],[{canResume:true},'SETTLEMENT_UNCERTAIN'],
  [{delivery:'served'},'DELIVERY_UNCERTAIN'],[{delivery:'reserved'},'DELIVERY_UNCERTAIN'],
  [{delivery:'uncertain'},'DELIVERY_UNCERTAIN'],[{txId:'bad'},'STATUS_MISMATCH'],
  [{confirmations:{required:2,observed:-1}},'STATUS_MISMATCH'],[{incident:'no'},'STATUS_MISMATCH']
]) test('M14.10 · unsafe reconciliation '+JSON.stringify(change),async t=>{
  t.mock.timers.enable({apis:['Date'],now:1800000000000})
  const {make,state,outcome}=setup(t)
  state.delayed=true
  const client=make()
  await client.get('/daily',options)
  Object.assign(outcome,{settlement:'reconciling',canResume:false},change)
  t.mock.timers.tick(2100)
  assert.equal((await client.wait(options.operationId)).code,code)
  assert.deepEqual(state.ops,['quote','pay','status'])
  assert.equal(state.signs,1)
  assert.equal(state.deliveries,0)
})

for(const [status,error,code] of [[409,'PAYMENT_REPLAY','PAYMENT_REPLAY'],
  [409,'secret-url','DELIVERY_CONFLICT'],[503,'PAYMENT_REPLAY','SUBMISSION_UNCERTAIN'],
  [400,'INVALID_PROOF','INVALID_PROOF'],[429,'unknown','RATE_LIMITED']])
test('M14.10 · allowlisted response '+status+' '+error,async t=>{
  t.mock.timers.enable({apis:['Date'],now:1800000000000})
  const {state,make}=setup(t)
  state.error=()=>Response.json({error,message:'secret-url'},{status,headers:{'retry-after':'15'}})
  const result=await make().get('/daily',options)
  assert.equal(result.code,code)
  if(status===429) assert.equal(result.retryAfterMs,15000)
  assert.equal(JSON.stringify(result).includes('secret-url'),false)
  assert.equal(state.signs,1)
  assert.equal(state.deliveries,0)
})

test('M14.10 · UI messages are local, distinct and never authorize another payment',async()=>{
  const {explainBuyerError:explain}=await import('@tollguard-stacks/sdk/buyer')
  for(const input of ['__proto__','constructor',new Error('secret-url'),{code:'secret-url'},null]){
    assert.equal(explain(input).code,'UNKNOWN_ERROR')
    assert.equal(JSON.stringify(explain(input)).includes('secret-url'),false)
  }
  assert.equal(explain({code:'PAYER_INSUFFICIENT_SBTC'}).action,'wallet')
  assert.equal(explain({error:'SPONSOR_INSUFFICIENT_STX'}).action,'sponsor')
  assert.equal(explain(Error('UNSAFE_STORE')).action,'store')
  assert.notEqual(explain('PAYMENT_REPLAY').message,explain('ALREADY_DELIVERED').message)
  const source=readFileSync(new URL('../src/buyer.ts',import.meta.url),'utf8')
  for(const [,code] of source.matchAll(/'([A-Z][A-Z_]+)'/g)){
    if(['GET','INVALID_HEADER'].includes(code)) continue
    const info=explain(code)
    assert.equal(info.code,code)
    assert.equal(info.automaticRepayment,false)
    assert.ok(info.message && info.guidance)
  }
})

test('M14.10 · inspect and wait handle throttling without repeating a payment',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1800000000000})
  const {make,state,transport}=setup(t)
  state.delayed=true
  const client=make({transport:async(url,init)=>{
    const result=await transport(url,init)
    return init.headers['tollguard-operation']==='status'?
      Response.json({error:'unknown'},{status:429,headers:{'retry-after':'5'}}):result
  }})
  await client.get('/daily',options)
  t.mock.timers.tick(2100)
  await assert.rejects(client.inspect(options.operationId),{message:'RATE_LIMITED',retryAfterMs:5000})
  const result=await client.wait(options.operationId)
  assert.equal(result.code,'RATE_LIMITED')
  assert.equal(result.retryAfterMs,5000)
  assert.equal(state.signs,1)
  assert.deepEqual(state.ops,['quote','pay','status','status'])
})

test('M14.10 · contradictory broadcast flag never allows a claim',async t=>{
  t.mock.timers.enable({apis:['Date'],now:1800000000000})
  const {make,state,outcome}=setup(t)
  state.delayed=true
  outcome.broadcast=false
  const client=make()
  await client.get('/daily',options)
  t.mock.timers.tick(2100)
  assert.equal((await client.wait(options.operationId)).code,'STATUS_MISMATCH')
  await assert.rejects(client.inspect(options.operationId),/STATUS_MISMATCH/)
  assert.equal(state.deliveries,0)
})
