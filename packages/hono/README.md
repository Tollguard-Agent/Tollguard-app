# @tollguard-stacks/hono

**Charge sBTC for a Hono 4 route on Stacks testnet.** Return HTTP 402 with the price, let the buyer authorize payment and run your resource handler only after the facilitator grants delivery.

**Hono 4** · **Node.js 24+** · **ES modules** · **TypeScript declarations included**

[Website](https://tollguard.dev) · [Source](https://github.com/Tollguard-Agent/Tollguard-app/tree/main/packages/hono) · [Changelog](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/packages/hono/CHANGELOG.md) · [Security](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/SECURITY.md)

## Install

```sh
npm install hono@^4.10.0 @tollguard-stacks/hono
```

## Sell a daily report for 125 sats

Save this application factory as `reports.mjs`. The merchant sets the price in satoshis and supplies a function that generates the report. Both endpoints use the same server-side configuration.

```js
import { Hono } from 'hono'
import { protect, paymentStatus } from '@tollguard-stacks/hono'

export function reports(backend, dailyReport) {
  const app = new Hono()
  const route = {
    ...backend,
    path: '/daily',
    resource: 'daily',
    version: 1,
    amountSats: 125n,
    mode: 'standard',
  }

  app.get(route.path, protect(route, async () => {
    return Response.json(await dailyReport())
  }))
  app.get('/v1/payments/:payId', paymentStatus(backend))
  return app
}
```

The callback receives the Hono context and must return a `Response` with status 200. You can use `c.json(data)` for JSON. This example uses the Node.js runtime and tests the app directly with `app.request`.

### Configure the route in TypeScript

Import the types directly from the adapter. The factory below accepts the three server settings and keeps the mode and price typed when you pass the result to `protect`.

```ts
import type { Backend, PaymentRoute } from '@tollguard-stacks/hono'

export function dailyRoute(backend: Backend): PaymentRoute {
  return {
    ...backend, path: '/daily', resource: 'daily', version: 1,
    mode: 'standard', amountSats: 125n, waitMs: 1500,
  }
}
```

`waitMs` is the initial wait for settlement in milliseconds (0–8000). A shorter wait can return `202` sooner. It does not reduce the confirmation threshold. The optional `backend.transport` receives the private merchant credential. Use it only for a trusted server-side connection to the configured facilitator.

## Test the price without a wallet

Save this as `check.mjs` next to `reports.mjs` and run `node check.mjs`. The synthetic backend values exercise local price discovery. This request never contacts a facilitator or transfers funds.

```js
import assert from 'node:assert/strict'
import { reports } from './reports.mjs'

let calls = 0
const app = reports({
  origin: 'https://reports.example',
  base: 'http://127.0.0.1:1/internal/v1/' + 'a'.repeat(64) + '/' + 'b'.repeat(64),
  credential: 'c'.repeat(64),
}, () => {
  calls++
  return { report: 'Private data' }
})

const response = await app.request('/daily')
assert.equal(response.status, 402)
assert.equal((await response.json()).amount, '125')
assert.equal(response.headers.get('cache-control'), 'private, no-store')
assert.match(response.headers.get('vary'), /payment-signature/i)
assert.equal(calls, 0)
console.log('402 · 125 sats · report withheld')
```

## Connect a testnet facilitator

Replace the sample values with trusted server configuration. Register the same public URL, resource, version, amount and settlement mode with the facilitator before accepting payments.

| Backend field | Value |
| --- | --- |
| `origin` | Public HTTPS origin such as `https://reports.example`, without a path or trailing slash. |
| `base` | Facilitator URL ending in `/internal/v1/{operatorId}/{merchantId}`. Each ID is 64 lowercase hex characters. Use HTTPS outside local loopback. |
| `credential` | Private merchant credential of 64 lowercase hex characters. Load it from a server-side secret manager. Keep it out of client code and logs. |

Use the [buyer SDK](https://github.com/Tollguard-Agent/Tollguard-app/tree/main/packages/sdk) to request a signed quote and submit a payer-signed transaction. The buyer needs no merchant credential. Keep the URL exact and send a bodyless GET without query parameters or range headers.

| Response on `GET /daily` | What happens next |
| --- | --- |
| `402` | A plain GET returns the price. A valid signed quote request returns the x402 v2 offer in `Payment-Required`. |
| `202` | Settlement is pending. Respect `Retry-After` and use a signed status query at the URL in `Location`. Resume the same purchase when ready. |
| `200` | The handler has produced the report. Save the body and the receipt in `Payment-Response`. |
| `503` with `DELIVERY_UNCERTAIN` | The handler or delivery acknowledgment may have failed. Reconcile the original purchase before attempting another charge. |

## Delivery and caching

- `protect(route, handler)` reserves delivery before running the handler. Keep it idempotent and return a bounded response because the adapter buffers the body. A lost connection can leave the buyer without a copy.
- `paymentStatus(backend)` handles signed status queries without running the report handler. A payment ID alone cannot authorize delivery.
- Both endpoints set `Cache-Control: private, no-store` and extend `Vary`, including on paid responses. Disable CDN and reverse proxy caching on both paths. Register `paymentCache` before other routes that need the cache policy. It merges `Vary` after downstream handlers return. This helper alone does not enforce payment.
- [Standard](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/docs/standard-http.md) coordinates replay protection through the facilitator. For [Strict](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/docs/strict-http.md), configure the corresponding on-chain replay guard and settlement policy with the facilitator and set `mode: 'strict'` on the route.

[Payment protocol](https://github.com/Tollguard-Agent/Tollguard-app/tree/main/packages/protocol) · [Report a bug](https://github.com/Tollguard-Agent/Tollguard-app/issues) · [Apache-2.0 license](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/LICENSE)
