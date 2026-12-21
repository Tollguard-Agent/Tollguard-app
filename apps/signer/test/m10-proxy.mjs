import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createPrivateKey, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { privateKeyToPublic, randomPrivateKey } from '@stacks/transactions'
import { signGet, headerSize } from '@tollguard-stacks/protocol'
import { stacksWallet, createTollguardClient } from '../../../packages/sdk/dist/buyer.js'
import { journal } from '../../../packages/sdk/dist/purchases.js'

const endpoints={
  origin:'http://127.0.0.1:18931',
  nginx:'http://127.0.0.1:18932',
  cloudflare:'https://dev-app.tollguard.dev'
}
function probeFor(t,target) {
  const path='/control-'+randomUUID().replaceAll('-','')+'.css'
  const traces=new Set()
  let endpoint=endpoints[target]
  async function listen(t,server) {
    server.prependListener('request',(_,res)=>{
      const trace=randomUUID()
      traces.add(trace)
      res.setHeader('X-M10-Origin',trace)
    })
    server.listen(target==='origin'?0:18931,'127.0.0.1')
    await once(server,'listening')
    t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections()}))
    if(target==='origin') endpoint='http://127.0.0.1:'+server.address().port
    return endpoint
  }
  async function request(step,url,headers,expected) {
    const r=await fetch(endpoint+url,{headers,redirect:'error',signal:AbortSignal.timeout(10000)})
    const h=r.headers, trace=h.get('x-m10-origin'), cf=h.get('cf-cache-status'), nginx=h.get('x-m10-cache')
    const cache=target==='nginx'?nginx:cf
    const vary=h.get('vary')??''
    const control=url===path
    t.diagnostic(JSON.stringify({step,status:r.status,trace,cf,nginx,ray:h.get('cf-ray'),age:h.get('age'),
      policy:h.get('cache-control'),vary,proofBytes:step==='over-limit'?12289:headerSize(headers),
      offerBytes:h.get('payment-required')?.length??0,receiptBytes:h.get('payment-response')?.length??0}))
    assert.equal(r.status,expected,step)
    if (target==='cloudflare') assert.ok(h.get('cf-ray'))
    if (control) {
      assert.equal(await r.text(),'/* control */')
      if (step==='cold'||target==='origin') assert.ok(traces.delete(trace))
      return {cache,trace}
    }
    assert.ok(traces.delete(trace),'origin trace missing or reused')
    if (target==='nginx') assert.equal(nginx,'BYPASS')
    if (target==='cloudflare') assert.ok(['DYNAMIC','BYPASS'].includes(cf),'unexpected CDN status '+cf)
    assert.ok(!h.has('age')||h.get('age')==='0')
    assert.equal(h.get('cache-control'),'private, no-store')
    for (const field of ['accept-encoding','payment-signature','tollguard-purchase-id','tollguard-resume',
      'tollguard-payer','tollguard-delivery-key','tollguard-merchant','tollguard-operation','authorization','cookie'])
      assert.ok(vary.toLowerCase().split(/, */).includes(field),field)
    assert.equal(h.has('payment-response'),step==='resume')
    assert.equal(h.has('payment-required'),step==='quote')
    const body=await r.clone().text()
    if (step==='resume') {
      assert.equal(body,'paid-resource-marker')
      assert.match(vary,/\borigin\b/i)
    } else assert.ok(!body.includes('paid-resource-marker'))
    if (expected===409) assert.equal(JSON.parse(body).error,'PAYMENT_REPLAY')
    return new Response(r.body,{status:r.status,headers:h})
  }
  async function control() {
    const cold=await request('cold',path,{},200)
    if (target!=='origin') assert.equal(cold.cache,'MISS')
    for(let i=0;i<5;i++) {
      const warm=await request('warm',path,{},200)
      if (target==='origin') return assert.notEqual(warm.trace,cold.trace)
      if (warm.cache==='HIT') return assert.equal(warm.trace,cold.trace)
      await delay(350)
    }
    assert.fail('no control HIT')
  }
  return {path,listen,request,control}
}

export function registerProxyTests({setup,merchant,chainFixture,origin,payee}) {
  const target=process.env.M10_TARGET
  assert.ok(Object.hasOwn(endpoints,target))
  for (const framework of ['Express','Hono']) for (const mode of ['standard','strict'])
    for (const sponsorship of ['managed','byos']) {
      test(['M10',target,framework,mode,sponsorship].join(' '),async t=>{
        const strict=mode==='strict'
        const ctx=await setup(t,sponsorship,900n,2,strict)
        const {base,credential,operator,merchant:merchantId,store,data,sponsor,advance,writers}=ctx
        const probe=probeFor(t,target)
        let runs=0,signs=0,failure,key
        await merchant(t,framework,{origin,base,credential,mode,path:'/daily',resource:'daily',version:1,
          amountSats:125n,waitMs:0},async()=>{
          runs++
          return new Response('paid-resource-marker',{headers:{Vary:'Origin','Cache-Control':'public'}})
        },probe)
        const {request}=probe
        await probe.control()
        await request('anonymous','/daily',{},402)
        const large={'payment-signature':''}
        large['payment-signature']='a'.repeat(12288-headerSize(large))
        await request('boundary-invalid','/daily',large,400)
        large['payment-signature']+='a'
        await request('over-limit','/daily',large,431)
        const payer=randomPrivateKey(),operationId=randomUUID()
        const wallet=stacksWallet({publicKey:privateKeyToPublic(payer),nextNonce:async()=>0n,
          authorize:async s=>{signs++;s.signOrigin(payer)}})
        const client=createTollguardClient({origin,wallet,store,network:'testnet',operatorId:operator,merchantId,
          resources:{'/daily':{resource:'daily',version:1,mode,payee,depth:2,sponsors:{[sponsorship]:sponsor},
            ...(strict?{settlement:writers[0],currentHeight:async()=>98}:{})}},
          async transport(url,{headers:h}){
            try {
              const op=h['tollguard-operation']
              const r=await request(op,url.slice(origin.length),h,{quote:402,pay:202,status:200,resume:200}[op])
              if (op==='quote') {
                data.q=JSON.parse(Buffer.from(r.headers.get('payment-required'),'base64')).accepts[0].extra.tollguard.terms
                key=createPrivateKey({key:Buffer.from(journal(store).read(operationId).purchase.secret,'base64'),type:'pkcs8',format:'der'})
              }
              return r
            } catch(e){failure=e;throw e}
          }})
        const pending=await client.get('/daily',{operationId,maxSats:125n})
        if (failure) throw failure
        assert.equal(pending.status,'pending',pending.code)
        assert.equal(runs,0)
        const {payId,purchaseId}=data.q
        assert.equal((await advance(payId)).state,'submitted')
        const fixture=chainFixture(ctx,payId)
        fixture.state.tip=101
        assert.equal((await fixture.tick()).canResume,true)
        await delay(pending.retryAfterMs+20)
        const result=await client.resume(operationId)
        if (failure) throw failure
        assert.equal(result.status,'delivered',result.code)
        await request('stranger','/daily',{cookie:'client=other'},402)
        await request('conditional','/daily',{'if-none-match':'*'},402)
        await request('query','/daily?other=1',{},400)
        await request('private-status','/v1/payments/'+payId,{},404)
        const proof=()=>signGet(origin+'/daily','resume',{'tollguard-merchant':merchantId,
          'tollguard-purchase-id':purchaseId,'tollguard-payer':data.q.payer,'tollguard-resume':payId},key)
        await Promise.all(Array.from({length:4},async()=>request('replay','/daily',await proof(),409)))
        assert.deepEqual([runs,signs,data.signs,data.broadcasts],[1,1,1,1])
        t.diagnostic(JSON.stringify({runs,signs,sponsorSigns:data.signs,broadcasts:data.broadcasts}))
      })
    }
}
