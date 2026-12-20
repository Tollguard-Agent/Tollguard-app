# @tollguard-stacks/protocol

**Build and verify sBTC payment requests on Stacks testnet.** Use these primitives when implementing a wallet, facilitator or independent verifier. The same payment terms produce the same commitment in Node.js and Clarity.

**Stacks testnet** · **Node.js 24+** · **ES modules** · **TypeScript declarations included**

[Website](https://tollguard.dev) · [Source](https://github.com/Tollguard-Agent/Tollguard-app/tree/main/packages/protocol) · [Changelog](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/packages/protocol/CHANGELOG.md) · [Security](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/SECURITY.md)

## Install

```sh
npm install @tollguard-stacks/protocol
```

For an agent that buys resources and recovers pending purchases, start with the [buyer SDK](https://github.com/Tollguard-Agent/Tollguard-app/tree/main/packages/sdk). For merchant routes, see [Express](https://github.com/Tollguard-Agent/Tollguard-app/tree/main/packages/express) or [Hono](https://github.com/Tollguard-Agent/Tollguard-app/tree/main/packages/hono).

## Verify a quote commitment offline

Save this [test vector](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/packages/protocol/test/fixture.mjs) as `quote.mjs` and run `node quote.mjs`. The fixed timestamps and synthetic identities make the result reproducible. No wallet, RPC connection or funds are needed.

```js
import assert from 'node:assert/strict'
import { commitment, testnet } from '@tollguard-stacks/protocol'

const address = 'ST000000000000000000002AMW42H'
const quote = {
  operatorId: '01'.repeat(32),
  merchantId: '02'.repeat(32),
  payId: '03'.repeat(32),
  purchaseId: '04'.repeat(32),
  deliveryHash: '05'.repeat(32),
  requestHash: '06'.repeat(32),
  resourceHash: '07'.repeat(32),
  subjectHash: null,
  payer: address,
  payee: testnet.token.split('.')[0],
  amount: '125',
  sponsor: address,
  sponsorship: 'managed',
  depth: 2,
  issued: 1800000000,
  expires: 1800000120,
  mode: 'standard',
  settlement: null,
}

const digest = commitment(quote)
assert.equal(digest, 'fbef2aa8118c935be5ec74de15475176d67608ef18936eebe45f1f2ef9363175')
assert.notEqual(commitment({ ...quote, amount: '126' }), digest)
console.log(digest)
```

Changing the price by one satoshi changes the commitment. A matching digest proves that the encoded terms agree. You still need to establish who authorized them and whether the payment settled.

## Match the buyer and merchant commitments

For a bodyless GET, the request digest covers the method, one LF byte and the exact public URL. The resource digest covers the configured name and decimal version. A reverse proxy's internal URL would produce a different commitment.

```js
import { hash } from 'node:crypto'

const url = 'https://reports.example/daily'
const requestHash = hash('sha256', 'GET\n' + url)
const resourceHash = hash('sha256', 'daily:1')
console.log({ requestHash, resourceHash })
```

Replace the corresponding synthetic fields in the vector to compute a report-specific digest. The buyer SDK's `requestHash(url)` uses this same encoding. Keep `amount: '125'` in protocol terms even though merchant routes use `amountSats: 125n`. A change in price, resource version or URL requires a fresh quote.

## Choose the right primitive

| Task | Exports | Integration responsibility |
| --- | --- | --- |
| Encode terms | `quoteTuple`, `commitment` | Derive the request and resource from the configured route. Hash the serialized Clarity tuple with SHA-256. |
| Check an offer | `paymentOption`, `checkOffer` | Supply trusted expected terms, the canonical public URL and current time. Pin the issuer and contract deployment for Strict. |
| Prepare and check a payment | `unsignedPayment`, `verifyPaymentBytes` | Have the wallet sign the sponsored transaction's origin only. Preserve the original authorization and check the sponsor policy. Verify chain inclusion and confirmation depth separately. |
| Authenticate a request | `signGet`, `verifyGet` | Bind the proof to the expected purchase and merchant. Atomically claim each verified nonce in shared storage. |

### Quote format

- Use the exported `Quote` type. Encode 32-byte IDs and hashes as 64 lowercase hexadecimal characters. Express `amount` as a positive decimal string in satoshis, timestamps in Unix seconds and `depth` as `1` or `2`.
- **Standard** uses `settlement: null` and carries the commitment in the transfer memo. **Strict** binds the settlement contract, version, replay guard, generation, issuer key ID and expiry height. Verify the issuer signature against the pinned key ID.
- Both modes support `managed` and `byos` sponsorship. Check the payer's liquid `sbtc-token` balance separately from locked tokens. The sponsor pays the STX fee.

### Signed HTTP requests

The RFC 9421 profile uses Ed25519 for `quote`, `pay`, `resume` and `status`. Proofs last 60 seconds with five seconds of clock tolerance. Accept only bodyless GET requests, reject duplicate signed fields before header normalization and derive the public URL from trusted configuration. Keep nonce claims until the deadline supplied by `verifyGet`.

## Interoperability

From the monorepo root, run `pnpm test` for local protocol tests or `pnpm contracts` with Clarinet for cross-language vectors. The optional `pnpm check:testnet` reads the public network and token source to check the pinned testnet profile.

[Protocol specification](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/docs/architecture/01-protocol.md) · [Test suite](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/packages/protocol/test/protocol.test.mjs) · [Report a bug](https://github.com/Tollguard-Agent/Tollguard-app/issues) · [Apache-2.0 license](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/LICENSE)
