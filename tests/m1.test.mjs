import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import { Hono } from 'hono'
import { api } from '../apps/api/dist/index.js'
import { LocalLedger, preflight, paymentHeaders } from '../packages/sdk/dist/index.js'
import { paymentCache as expressCache } from '../packages/express/dist/index.js'
import { paymentCache as honoCache } from '../packages/hono/dist/index.js'

async function serve(t, server) {
  t.after(() => server.close())
  await once(server, 'listening')
  return path => fetch('http://127.0.0.1:' + server.address().port + path)
}

for (const code of [200, 402]) {
  for (const name of ['Express', 'Hono']) {
    test(name + ' ' + code + ' preserves Vary and blocks caching', async t => {
      let response
      if (name === 'Express') {
        const app = express()
        app.get('/', expressCache, (_, res) => res.vary('Origin').status(code).send('fixture'))
        const request = await serve(t, app.listen(0, '127.0.0.1'))
        response = await request('/')
      } else {
        const app = new Hono()
        app.use(honoCache)
        app.get('/', c => c.text('fixture', code, { Vary: 'Origin' }))
        response = await app.request('/')
      }
      assert.equal(response.status, code)
      assert.equal(response.headers.get('Cache-Control'), 'private, no-store')
      assert.deepEqual(response.headers.get('Vary').split(/, */).sort(), ['Origin','Payment-Signature',
        'Tollguard-Purchase-Id','Tollguard-Resume','Tollguard-Payer','Tollguard-Delivery-Key',
        'Tollguard-Merchant','Tollguard-Operation','Authorization','Cookie'].sort())
    })
  }
}

const balances = { amount: 2n, payerSats: 2n, feeMicroStx: 3n, sponsorMicroStx: 3n }
test('payer has insufficient sBTC', () =>
  assert.throws(() => preflight({ ...balances, payerSats: 1n }), /PAYER_INSUFFICIENT_SBTC/))
test('sponsor has insufficient STX', () =>
  assert.throws(() => preflight({ ...balances, sponsorMicroStx: 2n }), /SPONSOR_INSUFFICIENT_STX/))
test('exact balances pass', () => preflight(balances))

function setup() {
  const ledger = new LocalLedger()
  const quote = { payId: 'p1', resource: 'GET /report', payee: 'merchant', asset: 'sBTC',
    amount: 2n, expiresAt: Date.now() + 60000 }
  ledger.issue(quote, 2)
  return { ledger, quote, receipt: { ...quote, confirmations: 2, txId: 'tx1' } }
}

test('two concurrent requests obtain one grant, tx cannot back another ID', async () => {
  const { ledger, receipt, quote } = setup()
  let deliveries = 0
  async function deliver() {
    await Promise.resolve()
    if (ledger.claim(receipt)) deliveries++
  }
  const results = await Promise.allSettled([deliver(), deliver()])
  assert.equal(deliveries, 1)
  assert.equal(results.find(r => r.status === 'rejected').reason.message, 'REPLAY')
  ledger.issue({ ...quote, payId: 'p2' })
  assert.throws(() => ledger.claim({ ...receipt, payId: 'p2' }), /REPLAY/)
})

for (const [key, value] of Object.entries({
  resource: 'GET /other', payee: 'other', amount: 3n, asset: 'STX', expiresAt: 0
})) {
  test('reject mismatch in ' + key, () => {
    const { ledger, receipt } = setup()
    assert.throws(() => ledger.claim({ ...receipt, [key]: value }), /BINDING_MISMATCH/)
    assert.equal(ledger.status('p1').state, 'issued')
  })
}

test('expiry denies authorization', t => {
  const { ledger, receipt } = setup()
  t.mock.timers.enable({ apis: ['Date'], now: receipt.expiresAt })
  assert.throws(() => ledger.claim(receipt), /EXPIRED/)
})

test('status by pay-id tracks confirmation threshold', async t => {
  const { ledger, receipt } = setup()
  const request = await serve(t, api(ledger).listen(0, '127.0.0.1'))
  assert.equal((await request('/v1/payments/missing')).status, 404)
  const read = async () => (await request('/v1/payments/p1')).json()
  assert.equal((await read()).state, 'issued')
  assert.equal(ledger.claim({ ...receipt, confirmations: 1 }), false)
  assert.equal((await read()).state, 'confirming')
  assert.equal(ledger.claim(receipt), true)
  assert.deepEqual(await read(), { payId: 'p1', state: 'confirmed', confirmations: 2, required: 2, txId: 'tx1' })
})

test('Vary preserves wildcard and deduplicates names without regard to case',()=>{
  assert.equal(paymentHeaders('Origin, *').Vary,'*')
  const names=paymentHeaders('Origin, payment-signature, oRiGin, COOKIE').Vary.toLowerCase().split(', ')
  assert.equal(new Set(names).size,names.length)
  assert.ok(names.includes('origin'))
})

import {listenOptions} from '../apps/api/dist/index.js'
import {connectionOptions} from '../packages/storage/dist/config.js'

test('M09.1 · local defaults and external database TLS, API host and ports',()=>{
  assert.deepEqual(listenOptions({}),{host:'127.0.0.1',port:3000})
  assert.deepEqual(listenOptions({TOLLGUARD_API_HOST:'0.0.0.0',TOLLGUARD_API_PORT:'8080'}),{host:'0.0.0.0',port:8080})
  const local=connectionOptions('app',{})
  assert.equal(local.database,'tollguard_test')
  assert.equal(local.port,55432)
  assert.equal(local.ssl,false)
  const options=connectionOptions('worker',{TOLLGUARD_PG_HOST:'pg.internal',TOLLGUARD_PG_DATABASE:'platform',
    TOLLGUARD_PG_PORT:'5433'})
  assert.equal(options.user,'tollguard_worker')
  assert.equal(options.host,'pg.internal')
  assert.equal(options.database,'platform')
  assert.equal(options.port,5433)
  assert.deepEqual(options.ssl,{rejectUnauthorized:true})
  for (const port of ['0','65536','-1','5432x','']) {
    assert.throws(()=>listenOptions({TOLLGUARD_API_PORT:port}),/INVALID_PORT/)
    assert.throws(()=>connectionOptions('app',{TOLLGUARD_PG_PORT:port}),/INVALID_PORT/)
  }
  assert.throws(()=>connectionOptions('app',{TOLLGUARD_PG_TLS:'allow'}),/INVALID_DATABASE_CONFIG/)
  assert.throws(()=>listenOptions({TOLLGUARD_API_HOST:''}),/INVALID_HOST/)
})

test('M14.10 · the merchant preserves throttle timing but never forwards private headers',async()=>{
  const {paymentEndpoint}=await import('../packages/sdk/dist/index.js')
  const id='1'.repeat(64)
  for(const op of ['quote','status','resume']){
    for(const delay of ['12','Mon, 21 Dec 2026 04:47:33 GMT','secret']){
      const config={origin:'https://merchant.example',base:'https://api.example/internal/v1/'+id+'/'+id,
        credential:id,transport:async()=>Response.json({error:'RATE_LIMITED'},{status:429,
          headers:{'retry-after':delay,'set-cookie':'secret','authorization':'secret'}})}
      const route={...config,path:'/daily',amountSats:125n,version:1,resource:'daily'}
      const endpoint=paymentEndpoint(config,op==='status'?undefined:route)
      const res=await endpoint({method:'GET',path:op==='status'?'/v1/payments/'+id:'/daily',body:false,
        headers:new Headers({'tollguard-operation':op,...(op==='resume'?{'tollguard-resume':id}:{})})},
        ()=>assert.fail('must not deliver'))
      assert.equal(res.status,429)
      assert.equal(res.headers.get('retry-after'),delay==='secret'?null:delay)
      assert.equal(res.headers.get('set-cookie'),null)
      assert.equal(res.headers.get('authorization'),null)
      assert.equal(res.headers.get('cache-control'),'private, no-store')
    }
  }
})
