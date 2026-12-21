// One dedicated M09 testnet purchase. A restart may observe, never create a second payment.
import {generateKeyPairSync,createPrivateKey,hash,randomBytes} from 'node:crypto'
import {once} from 'node:events'
import {createServer} from 'node:http'
import {join} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'
import {isDeepStrictEqual} from 'node:util'
import express from 'express'
import {Hono} from 'hono'
import {createAdaptorServer} from '@hono/node-server'
import {deserializeTransaction,privateKeyToPublic} from '@stacks/transactions'
import {signGet,deliveryHash,checkOffer,unsignedPayment} from '@tollguard-stacks/protocol'
import {preflight,remoteAuthority,testnetNode} from '@tollguard/sponsorship'
import {localDatabase,repository,workerDatabase,queue,observations} from '../../packages/storage/dist/index.js'
import {createTollguardClient,stacksWallet,openPurchaseStore} from '../../packages/sdk/dist/buyer.js'
import {journal} from '../../packages/sdk/dist/purchases.js'
import * as expressAdapter from '../../packages/express/dist/index.js'
import * as honoAdapter from '../../packages/hono/dist/index.js'
import {facilitator} from '../api/dist/facilitator.js'
import {worker} from '../worker/dist/index.js'
import {prepareRoute,strictDir,strictResource,issuerFor,ready,consumption,remainingBudget} from './strict-pilot.mjs'
import {quoteContractFee} from './deploy-testnet.mjs'
import {candidates} from './prepare-g1.mjs'
import {chainTip,observer,hiro} from '../worker/dist/observer.js'
import {signerServer} from './dist/index.js'
import {root,inspect,read,write,check} from './m09.mjs'
import {byos,mode,owner,startOwner,config,admin,database,authority,base,origin,resource as standardResource,dir,home,get,cap,sats} from './standard.mjs'

function ensure(ok,code) { if (!ok) throw Error(code) }
function report(data) { console.log(JSON.stringify(data)) }
const strict=process.argv[2]?.startsWith('strict-')??false
const profile=strict?'strict':'standard'
const resource=strict?strictResource:standardResource
const buyerDir=strict?strictDir:dir
const path='/'+resource
const operationPrefix='m09-'+profile+'-'+mode+'-'

async function run(cmd) {
  const send=cmd==='send-125'
  const rehearsal=cmd==='rehearse'
  if (rehearsal) ensure(strict && process.env.TOLLGUARD_ENABLE_TESTNET_BROADCAST!=='yes','INVALID_REHEARSAL')
  const plan=inspect(root)
  const {operatorId,merchantId,addresses:{payer,payee,[mode]:sponsor}}=plan
  check(dir,true)
  const {signer,worker:settings}=config(plan)
  for (const [name,value] of Object.entries({signer,worker:settings}))
    ensure(isDeepStrictEqual(value,JSON.parse(read(name==='signer'?owner:dir,name+'.json'))),'INVALID_CONFIG')
  const chain=testnetNode(base,false)
  const writer=strict?(cmd==='observe'?candidates(plan).writer:await ready(plan,chain)):undefined
  if (strict && cmd==='setup') {
    database(plan,false)
    prepareRoute(plan)
    report({resource,mode,writer,enabled:false})
    return
  }
  if (strict && cmd!=='observe') {
    const [buyer,wallet]=await Promise.all([chain.payer(payer),chain.sponsor(sponsor)])
    ensure(!buyer.busy && buyer.available>=BigInt(sats),'PAYER_NOT_READY')
    ensure(!wallet.busy && wallet.available>0n,'SPONSOR_NOT_READY')
    issuerFor(plan,writer)
    if (cmd==='check') {
      report({profile,mode,resource,writer,payerSats:String(buyer.available),
        sponsorMicroSTX:String(wallet.available),broadcast:false})
      return
    }
  }
  if (strict) signer.policy.writers=[writer]
  check(buyerDir,true)
  const credential=read(buyerDir,'merchant.key')
  const actor=hash('sha256',credential)
  const scope=`operator_id='${operatorId}' AND merchant_id='${merchantId}' AND credential_hash='${actor}'
    AND sponsor='${sponsor}' AND mode='${mode}'`
  function route(enabled) {
    const result=admin(`UPDATE sponsor_routes SET enabled=${enabled} WHERE ${scope}
      ${enabled?"AND NOT enabled AND max_fee="+cap:""} RETURNING enabled`)
    ensure(result===(enabled?'t':'f'),'ROUTE_ERROR')
  }
  if (cmd==='observe') route(false)
  database(plan,false,credential)
  let estimate
  if (strict) chain.estimate=async bytes=>{
    const tx=deserializeTransaction(bytes)
    ensure(tx.payload.functionName.content==='settle','INVALID_CALL')
    estimate=await quoteContractFee(tx,BigInt(cap))
    return BigInt(estimate.estimatedEachMicroSTX)
  }
  if (strict && (send || rehearsal)) {
    const ok=admin(`SELECT EXISTS(SELECT FROM access_grants WHERE credential_hash='${actor}'
      AND can_issue AND can_read AND revoked_at IS NULL AND valid_until>now())`)
    ensure(ok==='t','GRANT_EXPIRED')
  }
  const servers=[]
  async function listen(server,port=0) {
    servers.push(server)
    server.listen(port,'127.0.0.1')
    await once(server,'listening')
    return 'http://127.0.0.1:'+server.address().port
  }
  const db=localDatabase(read(root,'pg-app')), work=workerDatabase(read(root,'pg-worker'))
  const key=Buffer.from(read(root,'sponsorship-key'),'hex')
  let store,auth,stopOwner,executions=0,signatures=0,broadcasts=0
  try {
    const allAttempts=()=>work`SELECT attempt_id,pay_id,tx_id,state,error,fee,payer_nonce,sponsor_nonce
      FROM sponsor_attempts WHERE sponsor=${sponsor} AND credential_hash=${actor}`
    // Only a definitive fee denial before sponsor nonce reservation permits a fresh quote.
    const denied=r=>byos && r.state==='denied' && r.error==='FEE_CHANGED' && r.tx_id===null && r.sponsor_nonce===null
    const attempts=async()=> (await allAttempts()).filter(r=>!denied(r))
    const previous=await allAttempts()
    const index=previous.filter(denied).length
    const operationId=operationPrefix+String(index+1).padStart(3,'0')
    if (send || rehearsal) ensure(previous.every(denied),'ALREADY_ATTEMPTED')
    if (send && index) {
      const estimate=chain.estimate
      chain.estimate=async bytes=>{
        const fee=await estimate(bytes)
        // Allow a small fluctuation on a fresh attempt. The owner separately checks the live estimate.
        return fee>2750n ? fee : (fee*5n+3n)/4n
      }
    }
    const api=await listen(facilitator(repository(db,{chain,key,issuer:strict?issuerFor(plan,writer):undefined})))
    const opts={base:api+'/internal/v1/'+operatorId+'/'+merchantId,credential,origin,mode:profile,
      path,version:1,resource,amountSats:BigInt(sats),waitMs:0}
    const content='Tollguard M09 · '+profile+' '+mode+' · 125 sats'
    const handler=async()=>{executions++;return new Response(content)}
    const app=express(),other=new Hono()
    app.get(path,expressAdapter.protect(opts,handler))
    app.get('/v1/payments/:payId',expressAdapter.paymentStatus(opts))
    other.get(path,honoAdapter.protect(opts,handler))
    const host=await listen(createServer(app))
    const alternate=await listen(createAdaptorServer({fetch:other.fetch}))
    let payId,attemptId
    if (!byos) {
      const privileged=authority(signer,chain,false)
      auth=privileged
      const limited={lookup:auth.lookup,reconcile:auth.reconcile,async sign(order){
        ensure(send && order.id===attemptId && order.terms.payId===payId && order.terms.amount===sats &&
          order.terms.payer===payer && order.terms.payee===payee && order.terms.mode===profile,'ORDER_CONFLICT')
        return privileged.sign(order)
      }}
      await listen(signerServer(limited,{cert:get('server.pem'),key:get('server.key'),ca:get('client.pem')},
        signer.clientFingerprint),signer.port)
    } else if (!send) stopOwner=await startOwner(rehearsal?'check':'observe',sponsor,'','','',profile)
    const remote=remoteAuthority(settings.routes[0].endpoint,{cert:get('client.pem'),key:get('client.key'),ca:get('server.pem')})
    if (rehearsal) {
      const {privateKey,publicKey}=generateKeyPairSync('ed25519')
      const purchaseId=randomBytes(32).toString('hex')
      const url=origin+path
      const headers=await signGet(url,'quote',{'tollguard-purchase-id':purchaseId,
        'tollguard-merchant':merchantId,'tollguard-payer':payer},privateKey)
      const response=await fetch(host+path,{headers,redirect:'error',signal:AbortSignal.timeout(20000)})
      await response.body?.cancel()
      const raw=response.headers.get('payment-required')
      ensure(response.status===402 && raw && raw.length<=12288,'OFFER_REQUIRED')
      const message=JSON.parse(Buffer.from(raw,'base64').toString())
      const {terms:q,signature}=message.accepts[0].extra.tollguard
      checkOffer(message,url,q,Math.floor(Date.now()/1000),signature)
      const {expiryHeight,...deployment}=q.settlement
      ensure(q.purchaseId===purchaseId && q.operatorId===operatorId && q.merchantId===merchantId &&
        q.deliveryHash===deliveryHash(publicKey.export({format:'jwk'}).x) && q.subjectHash===null &&
        q.requestHash===hash('sha256','GET\n'+url) && q.resourceHash===hash('sha256',resource+':1') &&
        q.mode==='strict' && q.amount===sats && q.depth===2 && q.payer===payer && q.payee===payee &&
        q.sponsor===sponsor && q.sponsorship===mode && isDeepStrictEqual(deployment,writer),'OFFER_MISMATCH')
      const buyer=await chain.payer(payer)
      const tx=await unsignedPayment(q,privateKeyToPublic(read(home,'payer.key')),buyer.nonce,signature)
      const originBytes=tx.serialize()
      const fee=await preflight(chain,q,originBytes,buyer.nonce)
      const wallet=await chain.sponsor(sponsor)
      const decision=await remote.lookup({id:randomBytes(32).toString('hex'),terms:q,origin:originBytes,fee:String(fee)})
      ensure(decision.state==='unknown' && !wallet.busy && wallet.available>=fee,'SPONSOR_NOT_READY')
      database(plan,false,credential)
      ensure(!executions && !(await allAttempts()).length && !broadcasts && !signatures,'UNEXPECTED_ATTEMPT')
      const budget=remainingBudget(plan)
      report({utc:new Date().toISOString(),profile,mode,resource,amountSats:q.amount,depth:q.depth,
        http:response.status,issuerVerified:true,expiryHeight,mtlsLookup:true,bytes:tx.serializeBytes().length,
        payerSats:String(buyer.available),sponsorMicroSTX:String(wallet.available),estimate,budget,
        affordable:estimate.withinLimit && BigInt(budget.remainingMicroSTX)>=fee,
        routeEnabled:false,paymentSigned:false,broadcast:false})
      return
    }
    const jobs=worker({key,jobs:queue(work),routes:[{operatorId,sponsor,mode,authority:remote}],
      chain:{...chain,async broadcast(bytes) {
        ensure(send && ++broadcasts===1,'BROADCAST_DISABLED')
        return testnetNode(base,true).broadcast(bytes)
      }}})
    if (send && !index) write(buyerDir,'buyer.key',randomBytes(32).toString('hex'))
    store=openPurchaseStore({path:join(buyerDir,'buyer.sqlite'),key:Buffer.from(read(buyerDir,'buyer.key'),'hex'),
      agentId:'m09-testnet',create:send && !index})
    if (send && index) {
      const old=journal(store).read(operationPrefix+String(index).padStart(3,'0'))?.purchase
      ensure(old?.phase==='submitted' && previous.some(r=>r.pay_id===old.quote.payId && denied(r)),'PREVIOUS_ORDER_MISMATCH')
    }
    const payerKey=read(home,'payer.key')
    const wallet=stacksWallet({publicKey:privateKeyToPublic(payerKey),
      async nextNonce(){
        const state=await chain.payer(payer)
        ensure(!state.busy && state.available>=BigInt(sats),'PAYER_NOT_READY')
        return state.nonce
      },
      async authorize(tx,q){
        ensure(send && ++signatures===1 && q.amount===sats && q.payer===payer && q.payee===payee &&
          q.sponsor===sponsor && q.sponsorship===mode && q.depth===2 && q.mode===profile,'UNAUTHORIZED')
        if (strict) {
          const fee=await chain.estimate(tx.transaction.serialize())
          ensure(fee<=BigInt(remainingBudget(plan).remainingMicroSTX),'SPONSOR_BUDGET_EXCEEDED')
        }
        payId=q.payId
        tx.signOrigin(payerKey)
      }})
    const client=createTollguardClient({origin,wallet,store,network:'testnet',operatorId,merchantId,
      resources:{[path]:{resource,version:1,mode:profile,...(strict?{settlement:writer,currentHeight:async()=>(await chainTip(hiro(base))).height}:{}),payee,depth:2,sponsors:{[mode]:sponsor}}},
      async transport(target,init){
        ensure(target.startsWith(origin+'/'),'UNEXPECTED_ORIGIN')
        const r=await fetch(host+target.slice(origin.length),init)
        report({operation:init.headers['tollguard-operation'],http:r.status})
        return new Response(r.body,{status:r.status,headers:r.headers})
      }})
    async function captureStatus(stage) {
      const pending=journal(store).read(operationId).purchase
      const key=createPrivateKey({key:Buffer.from(pending.secret,'base64'),format:'der',type:'pkcs8'})
      const target='/v1/payments/'+payId
      const headers=await signGet(origin+target,'status',{'tollguard-merchant':merchantId,
        'tollguard-purchase-id':pending.purchaseId,'tollguard-payer':payer},key)
      const response=await fetch(host+target,{headers,redirect:'error',signal:AbortSignal.timeout(5000)})
      const body=await response.json()
      ensure(response.ok && body.payId===payId && body.mode===profile,'STATUS_MISMATCH')
      report({stage,http:response.status,body})
    }
    if (send) {
      try {
        route(true)
        const pending=await client.get(path,{operationId,maxSats:BigInt(sats)})
        ensure(pending.status==='pending' && signatures===1 && executions===0,pending.code??'NOT_PENDING')
        const rows=await attempts()
        ensure(rows.length===1 && rows[0].pay_id===payId && rows[0].state==='queued','UNEXPECTED_ATTEMPT')
        attemptId=rows[0].attempt_id
        if (strict) await captureStatus('admitted')
        if (byos) stopOwner=await startOwner('pay',sponsor,attemptId,payId,payer,profile)
        await jobs(attemptId)
      } finally { route(false) }
    }
    const purchase=journal(store).read(operationId)?.purchase
    ensure(purchase?.phase==='submitted','NO_PENDING_PURCHASE')
    const q=purchase.quote
    payId=q.payId
    const rows=await attempts()
    ensure(rows.length===1 && rows[0].pay_id===payId,'ATTEMPT_CONFLICT')
    const row=rows[0]
    report(row)
    ensure(row.tx_id && ['broadcasting','submitted','spent'].includes(row.state),'CHECK_ATTEMPT')
    const poll=observer(observations(work),hiro(base))
    for (let i=0;i<60;i++) {
      await poll(payId)
      const [v]=await work`SELECT settlement,observed,reason,block_height,incident FROM payment_views WHERE pay_id=${payId}`
      report(v)
      ensure(!v.incident && v.settlement!=='failed','SETTLEMENT_FAILED')
      if (v.settlement==='confirmed' && v.observed>=2) {
        if (strict) {
          report(await consumption(q,v.block_height))
          await captureStatus('confirmed')
        }
        break
      }
      ensure(i<59,'PENDING_CONFIRMATIONS')
      await sleep(4000)
    }
    await sleep(Math.max(0,purchase.nextCheck-Date.now()+50))
    const result=await client.resume(operationId)
    ensure(result.status==='delivered' && result.receipt.transaction===row.tx_id &&
      await result.response.text()===content,result.code??'DELIVERY_FAILED')
    const deliveryKey=createPrivateKey({key:Buffer.from(purchase.secret,'base64'),format:'der',type:'pkcs8'})
    const headers=await signGet(origin+path,'resume',{'tollguard-merchant':merchantId,
      'tollguard-purchase-id':q.purchaseId,'tollguard-payer':payer,'tollguard-resume':payId},deliveryKey)
    const replay=await fetch(alternate+path,{headers})
    const err=(await replay.json()).error
    ensure(replay.status===409 && err==='PAYMENT_REPLAY' && executions===1,'REPLAY_CHECK_FAILED')
    report({executions,replay:replay.status,error:err,cache:result.response.headers.get('cache-control'),
      vary:result.response.headers.get('vary'),routeEnabled:false})
    for (let i=0;i<4 && (await attempts())[0].state!=='spent';i++) {
      await sleep(2200)
      await jobs(row.attempt_id)
    }
    ensure((await attempts())[0].state==='spent','RECONCILIATION_PENDING')
    database(plan,false,credential)
    report({profile,utc:new Date().toISOString(),sponsorship:mode,payId,txId:row.tx_id,network:'testnet',sats,feeMicroSTX:String(row.fee),
      payer,payee,sponsor,accounting:'spent',delivery:'served'})
  } finally {
    for (const server of servers) server.close()
    store?.close()
    stopOwner?.()
    auth?.close()
    await Promise.all([db.end(),work.end()])
  }
}

if (import.meta.main) {
  process.umask(0o077)
  try {
    const cmd=process.argv[2]?.replace(/^strict-/,'')
    ensure(process.argv.length===(byos?4:3) && (['send-125','observe'].includes(cmd) || (strict && ['setup','check','rehearse'].includes(cmd))),'INVALID_COMMAND')
    ensure(cmd!=='send-125' || process.env.TOLLGUARD_ENABLE_TESTNET_BROADCAST==='yes','BROADCAST_DISABLED')
    if (strict && cmd==='send-125') ensure(process.env.TOLLGUARD_STRICT_MANIFEST===candidates().manifestHash,'UNAPPROVED_MANIFEST')
    await run(cmd)
  } catch (error) {
    console.error(/^[A-Z_]+$/.test(error.message)?error.message:'M09_FAILED',error.stack?.match(/standard-payment.mjs:\d+/)?.[0])
    process.exitCode=1
  }
}
