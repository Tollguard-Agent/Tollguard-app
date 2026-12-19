import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import express from 'express'
import { Hono } from 'hono'
import { api } from '../apps/api/dist/index.js'
import { LocalLedger, preflight } from '../packages/sdk/dist/index.js'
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
      assert.deepEqual(response.headers.get('Vary').split(/, */).sort(), ['Origin', 'Payment-Signature'])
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
