# Standard HTTP payments · M06

The server uses Node 24, a Standard policy already registered in PostgreSQL and an authorized merchant backend. The payer only needs the [SDK wallet and store](../packages/sdk/README.md). The tests in this monorepo use the local packages. The same packages are [published on npm](M11-release.md).

## Server

Mount the routes on the configured public origin. The backend connects to the facilitator over HTTPS or loopback HTTP. Keep the credential only on the server and resolve the merchant from trusted configuration. The price, name and version must match the policy. The policy sets the recipient, sponsor and depth.

```ts
import express from 'express'
import { protect, paymentStatus } from '@tollguard-stacks/express'

const app = express()
const backend = {
  origin: 'https://reports.example',
  base: config.facilitator + '/internal/v1/' + config.operatorId + '/' + config.merchantId,
  credential: config.merchantCredential,
}
const route = {
  ...backend, path: '/daily', resource: 'daily', version: 1,
  amountSats: 125n, waitMs: 1500,
}
app.get(route.path, protect(route, async () => Response.json(await dailyReport())))
app.get('/v1/payments/:payId', paymentStatus(backend))
```

In Hono, use the same configuration objects.

```ts
import { Hono } from 'hono'
import { protect, paymentStatus } from '@tollguard-stacks/hono'

const app = new Hono()
app.get(route.path, protect(route, async c => c.json(await dailyReport())))
app.get('/v1/payments/:payId', paymentStatus(backend))
```

The middleware is terminal. The callback returns a Response 200 and runs only after the reservation. Avoid writing directly to the socket, and limit the response size because it is held in memory. Apply your own authentication before the middleware when it applies. M06 covers GET without a body on static routes made of letters, digits, hyphens and slashes, with no parameters and no content dimensions selected by the client. Keep the sold version available for purchases in progress.

## Buyer with existing x402 routes

```ts
import { routeX402 } from '@tollguard-stacks/sdk/x402'

// buyerConfig uses the same configuration as createTollguardClient.
// The Tollguard transport is fetch without automatic payment interceptors.
const client = routeX402(buyerConfig, {
  urls: ['https://other.example/data'],
  fetch: url => existingX402Fetch(url),
})
const purchase = await client.get('https://reports.example/daily', {
  operationId: job.id, maxSats: 125n,
})
if (!(purchase instanceof Response) && purchase.status === 'pending') {
  const result = await client.wait(purchase.operationId)
  // Handle delivered, pending, rejected or review.
}
```

The declared external routes receive only the URL and return their original Response. The Tollguard routes return BuyerResult. A rejected or uncertain purchase never passes to the other client. Ambiguous and overlapping destinations are excluded.

## Sequence and guarantees

| Request to the merchant | Result |
|---|---|
| Public GET | Informative 402 without an executable offer. |
| GET with a quote proof | 402 with PAYMENT-REQUIRED v2, exact, upfront, one Standard option and Q. The facilitator validates the signature and commits the nonce before issuing the offer. A retry requires a new HTTP signature for the same purchase. |
| GET with PAYMENT-SIGNATURE and a pay proof | The facilitator validates the order and commits its admission before waiting. If the [observer](../apps/worker/README.md) confirms in time, it reserves and the merchant returns 200 with PAYMENT-RESPONSE. |
| If it is still pending | 202 with a relative Location and Retry-After. The wait can be set between 0 and 8000 ms, 1500 ms by default. |
| Signed GET to the status | Status without protected content. A missing proof, or someone else's, receives 404. |
| Original GET with a resume proof | Same reservation as the immediate branch. Competitors with a fresh proof receive 409 without the resource. An HTTP signature that was already used is rejected. |

The responses apply `Cache-Control: private, no-store` and keep the `Vary` dimensions together with the payment and authorization fields of the [protocol](architecture/01-protocol.md), including `Cookie`. Do not configure later layers that replace these policies. The closing token and the credentials stay in the backend. An uncertain reservation blocks new executions. The guarantee covers at most one execution of the resource, even if the HTTP response is lost.

## Verifiable interoperability

Run `pnpm test` and `pnpm test:db` with Docker. The [integration suite](../apps/signer/test/sponsorship.test.mjs) starts Express and Hono, the facilitator, mTLS signing and PostgreSQL. It maps the test HTTPS URL to local servers and simulates the chain. It uses `@x402/core` 2.34.0 to validate the schemas and the encoding of the messages. The `tollguard-stacks-standard-v1` profile and the `stacks:2147483648` testnet network require the adapter and a compatible Stacks wallet. The envelope test does not prove that a generic interceptor can sign memo Q or resume the purchase. See the [integration profile](architecture/05-integration.md) and the [local outputs](../evidence/m1/README.md).
