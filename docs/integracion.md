# Integrate a 125-sat report

[Release 0.1.3](M11-release.md) uses Node 24, ESM and Stacks testnet. Install the client with `npm install @tollguard-stacks/sdk@0.1.3`. The merchant registers a static GET resource and the buyer authorizes at most 125 sats of sBTC.

## Merchant

1. Agree with the operator on the HTTPS origin, the operator and merchant identifiers, the resource version, price, payee, sponsor and depth. Register the policy in PostgreSQL. Only the merchant's backend receives the integration credential.
2. Choose [Express](../packages/express/README.md) or [Hono](../packages/hono/README.md). Mount `GET /daily` and `GET /v1/payments/:payId` on the same origin. The [backend](standard-http.md) configuration example is common to both. Authenticate the user before the middleware if the product requires it.
3. The callback returns a Response 200. Do not run the work before reserving. Keep the sold version available while there are purchases in progress. Keep `private, no-store` and Vary, with no proxy cache on protected routes and no header logging.
4. For [Strict](strict-http.md), add the trusted deployment to the merchant, buyer, issuer and signer. Verify G1 and Settlement before enabling the resource. Standard uses the direct transfer and the facilitator's delivery record.

## Buyer or agent

Use the [full SDK example](../packages/sdk/README.md) to build client with the payer's wallet, a private SQLite file and a persistent key. Verify the policy through an independent channel. The buyer does not need a Tollguard API key. The temporary key of a purchase signs the HTTP requests, and the wallet authorizes the spend.

```js
const operationId = job.id
let result = await client.get('/daily', { operationId, maxSats: 125n })
if (result.status === 'pending') result = await client.wait(operationId)
if (result.status === 'delivered') {
  const report = await result.response.json()
  await saveReport(report, result.receipt)
}
```

The integrator provides job and saveReport. Keep the same operationId after a restart. To query without delivery, use `client.inspect(operationId)`. To resume a pending purchase, use `client.resume(operationId)` and respect Retry-After. With review or rejected, stop economic retries and verify the cause. A second access does not recover content that was already delivered. For external x402, configure explicit routes with [routeX402](standard-http.md). Do not chain two payment interceptors.

## Operator and sponsor

Run the [migrations](../packages/storage/README.md), provision credentials and a limited route per merchant, and configure the [signer](../packages/sponsorship/README.md) with mTLS. Apply limits per transaction and per day. In Managed, the operator covers the fee. In BYOS, the owner operates their signer and controls their caps. In both cases the payer signs the origin. Separate the API, worker, observer and signer processes. See [worker operation](../apps/worker/README.md), [recovery and migration](M10-independencia.md) and [security](../SECURITY.md).

## Acceptance

The pending sequence is 402 with an offer, 202 with a wait, 200 for status and 200 for delivery. A fresh resume proof after delivery returns 409. Someone else who only knows the payId receives 404 on status. An anonymous GET to the resource returns 402. Repeat with `pnpm test:m10` and review the [traces per framework](../evidence/m1/m10/README.md). The [dashboard](../apps/dashboard/README.md) separates the public evidence from a private purchase.

## M14.10 recovery and messages

Available since 0.1.3. Version 0.1.2 can return SETTLEMENT_UNCERTAIN during a reconciliation. Keep the journal and query the same operation. In M14.10, `wait` queries again if the status is reconciling, the resource has not been delivered, there is no incident and canResume is false. It schedules queries for two minutes per call, with a minimum of two seconds, and respects Retry-After. If the next check would exceed the deadline, it returns pending with the delay. Canceling the wait does not revert the payment.

| Signal | Message to the buyer and safe operation |
|---|---|
| pending, submitted, included, reconciling | We are verifying your payment. Save the identifier and wait for the next query. |
| LIMIT_EXCEEDED | The price is above the authorized maximum. Do not raise the limit on your own. |
| PAYER_INSUFFICIENT_SBTC | Check the sBTC in the buyer's wallet. |
| SPONSOR_INSUFFICIENT_STX, SPONSOR_BUDGET_EXCEEDED | The sponsor must step in. Do not ask the buyer for STX. |
| RATE_LIMITED | Wait for the time given by retryAfterMs. Query the same ID if there is an admitted purchase. |
| SPONSOR_DENIED | Denial without a specific cause. Only state that nothing was broadcast if inspect confirms broadcast false. |
| SETTLEMENT_UNCERTAIN, SUBMISSION_UNCERTAIN | Query the same operation with inspect. If it persists, tell the operator. |
| DELIVERY_UNCERTAIN, incident | Stop the delivery. Keep the journal and request a review. |
| ALREADY_DELIVERED, PAYMENT_REPLAY | The first response comes from the local journal and the second one from the server. Do not repeat the payment. |
| UNSAFE_STORE | Check the permissions of the original journal. Keep the key and the data. |

Use [explainBuyerError](../packages/sdk/README.md#buyer-recovery-and-messages-m1410-after-012) to get the code, text and action. The [catalog](../packages/sdk/src/buyer-errors.ts) groups the actions inspect, support, wallet, sponsor, policy, store and stop. The action guides a person. No code allows authorizing another purchase automatically. Save the payId, the UTC time and the version for support. Leave out signatures, private responses, secrets and journal data.
