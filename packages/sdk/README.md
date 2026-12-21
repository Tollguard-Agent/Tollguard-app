# @tollguard-stacks/sdk

**Let a Node.js agent pay for an HTTP resource with sBTC on Stacks testnet.** Your wallet signs the payment, a sponsor pays the STX network fee, and the SDK retrieves the resource once the merchant confirms settlement. Buyers need no Tollguard account or API key.

**Stacks testnet** · **Node.js 24+** · **ES modules** · **TypeScript declarations included**

[Website](https://tollguard.dev) · [Source](https://github.com/Tollguard-Agent/Tollguard-app/tree/main/packages/sdk) · [Changelog](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/packages/sdk/CHANGELOG.md) · [Security](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/SECURITY.md)

## Install

```sh
npm install @tollguard-stacks/sdk
```

The `/buyer` and `/x402` imports come with the SDK. The buyer uses Node's built-in SQLite and requires persistent local storage.

## Try a balance check offline

Run this example as `check.mjs` with `node check.mjs`. It checks sample balances locally without a wallet, network request or transaction.

```js
import { preflight } from '@tollguard-stacks/sdk'

preflight({
  amount: 125n,             // sBTC in satoshis
  payerSats: 500n,
  feeMicroStx: 6_500n,      // STX in microSTX
  sponsorMicroStx: 10_000n,
})
console.log('Both balances cover the payment')
```

Change `payerSats` to `124n` to see `PAYER_INSUFFICIENT_SBTC`. Restore it and set `sponsorMicroStx` to `6_499n` to see `SPONSOR_INSUFFICIENT_STX`. This check uses only the values you supply.

## Buy a daily report for up to 125 sats

An agent requests `GET /daily`. On HTTP 402, the SDK checks the merchant's offer against your policy before asking the wallet to sign. This example accepts a managed sponsor and requires two confirmations.

Supply three inputs from your application.

- **Merchant policy.** Obtain the exact HTTPS origin (without a trailing slash), operator and merchant IDs (each 64 lowercase hex characters), payee and sponsor addresses through a trusted channel. Verify the path, resource name and version independently of the 402 response.
- **Wallet.** Provide a funded testnet `BuyerWallet` that can sign only the origin of a sponsored transaction. Coordinate nonces across all jobs using that wallet.
- **Storage.** Use an absolute SQLite path in a private directory, a stable agent ID and a random 32-byte encryption key from your secret manager. Set `create: true` only when provisioning a new file.

```ts
import {
  createTollguardClient,
  openPurchaseStore,
  type BuyerWallet,
} from '@tollguard-stacks/sdk/buyer'

type ReportConfig = {
  origin: string
  operatorId: string
  merchantId: string
  payee: string
  sponsor: string
  wallet: BuyerWallet
  storage: Parameters<typeof openPurchaseStore>[0]
}

export function reportClient(config: ReportConfig) {
  const store = openPurchaseStore(config.storage)
  try {
    const client = createTollguardClient({
      network: 'testnet',
      origin: config.origin,
      operatorId: config.operatorId,
      merchantId: config.merchantId,
      wallet: config.wallet,
      store,
      resources: {
        '/daily': {
          resource: 'daily', version: 1, mode: 'standard', depth: 2,
          payee: config.payee,
          sponsors: { managed: config.sponsor },
        },
      },
    })
    return { client, store }
  } catch (error) {
    store.close()
    throw error
  }
}

export async function buyReport(config: ReportConfig, operationId: string) {
  const { client, store } = reportClient(config)
  try {
    let result = await client.get('/daily', { operationId, maxSats: 125n })
    if (result.status === 'pending') result = await client.wait(operationId)
    if (result.status === 'delivered') {
      console.log('Payment transaction', result.receipt.transaction)
      // The caller can now read result.response and save the receipt.
    }
    return result
  } finally {
    store.close()
  }
}
```

Pass a durable job ID as `operationId`. Generate it once per intended purchase and save it **before** calling `buyReport`. The ID stays local. Reuse it with the same path and price cap across retries.

### Connect a wallet

Implement `BuyerWallet.signOrigin(unsigned, terms)` to approve the terms and return signed transaction bytes without broadcasting. For a Stacks.js integration, `stacksWallet({ publicKey, nextNonce, authorize })` supplies a transaction signer and the quoted terms to your `authorize` callback. Call `signer.signOrigin` inside the wallet after approval. Keep the spending key there. The SDK checks the signed transaction before submission.

### Match the merchant's route

For the Express and Hono report examples, configure `/daily`, resource `daily`, version `1` and Standard mode on both sides. The merchant sets `amountSats: 125n`. The buyer's `maxSats: 125n` is a ceiling. Keep it independent of the price returned by the server.

For wallet policy checks, `PaymentTerms` from `@tollguard-stacks/sdk/buyer` is the full protocol quote. Its `amount` is a decimal string. Compare it as an integer before signing. The following guard supplements the SDK's checks and your wallet's approval policy.

```ts
import type { PaymentTerms } from '@tollguard-stacks/sdk/buyer'

export function checkReportBudget(terms: Readonly<PaymentTerms>) {
  if (BigInt(terms.amount) > 125n) throw new Error('REPORT_BUDGET_EXCEEDED')
}
```

## Recover a purchase

After a restart, call `reportClient` with the same wallet, file, key and agent ID and `create: false`. Choose the operation based on what you need. Close the store after all calls finish.

| Call | Behavior |
| --- | --- |
| `await client.inspect(operationId)` | Sign a status query with the temporary purchase key. Never request delivery. |
| `await client.resume(operationId)` | Check the saved purchase once and request delivery if confirmed and available. |
| `await client.wait(operationId, signal)` | Poll with `Retry-After` for a two-minute scheduling window. Aborting stops polling and leaves the payment intact. |

**Never generate a new operation ID just because a response timed out.** Handle the returned `status` explicitly.

| Status | What your agent should do |
| --- | --- |
| `delivered` | Consume `response` and persist `receipt`. The SDK checks receipt fields. The merchant verifies chain confirmations. The response is buffered in memory and never saved to SQLite. |
| `pending` | Schedule another check after `retryAfterMs` with the same operation ID. |
| `rejected` | Check `code` and resolve the policy, balance or wallet issue before authorizing a new purchase. |
| `review` | Pause automated spending. For `AUTHORIZATION_REQUIRED`, repeat `get` with the original arguments. For `SIGNATURE_UNCERTAIN` or lost delivery, reconcile with the merchant first. |

Each purchase gets a temporary Ed25519 key. The store encrypts records with AES-256-GCM and retains status proofs for seven days after closure. Older records may return `NO_STATUS_PROOF`. Protect backups and reconcile stale copies before restoring them. Separate files cannot coordinate concurrent attempts to sign or claim the same purchase.

## Choose a payment policy

- **Sponsorship.** Use `sponsors: { byos: address }` to allow only the merchant's own sponsor. Include both `managed` and `byos` to accept either configured address.
- **Standard.** The merchant coordinates replay protection and one-time delivery. See the [Standard HTTP flow](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/docs/standard-http.md).
- **Strict.** Add on-chain replay protection with `mode: 'strict'`. Pin `settlement` fields `contract`, `version`, `guard`, `generation` and `issuerKeyId`. Supply `currentHeight()` from a trusted chain reader. The SDK requires at least four blocks of validity before and after signing. See the [Strict HTTP flow](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/docs/strict-http.md).

## Integrate with existing APIs

**Already using x402?** Import `routeX402` from `@tollguard-stacks/sdk/x402` and call `routeX402(buyerConfig, { urls, fetch })`. List the exact HTTPS URLs your existing client handles in `urls` and pass its request function as `fetch`. Keep those URLs separate from Tollguard routes. Route requests before automatic payment interceptors and never forward purchase proofs between clients.

**Selling access?** Protect merchant routes with [Express](https://github.com/Tollguard-Agent/Tollguard-app/tree/main/packages/express) or [Hono](https://github.com/Tollguard-Agent/Tollguard-app/tree/main/packages/hono). The SDK's `LocalLedger` is for simulations only.

[Buyer integration tests](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/packages/sdk/test/buyer.test.mjs) · [Report a bug](https://github.com/Tollguard-Agent/Tollguard-app/issues) · [Apache-2.0 license](https://github.com/Tollguard-Agent/Tollguard-app/blob/main/LICENSE)

## Windows journals and payment errors

Use a dedicated local NTFS directory owned by the current user. For an elevated Windows process, the local Administrators group may be the default owner. An explicit or inherited grant to the individual user is required in either case. Both the directory and the file must restrict access to the current user, SYSTEM and local Administrators. The SDK checks the ACL through Windows PowerShell before opening SQLite. It fails closed if access cannot be verified. To create a **new** private directory, run this in PowerShell as the buyer user. Do not change permissions on a shared directory.

```powershell
$dir = Join-Path $env:LOCALAPPDATA 'TollguardBuyer'
New-Item -ItemType Directory -Path $dir -ErrorAction Stop
$sid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
icacls.exe $dir /inheritance:r /grant:r "*${sid}:(OI)(CI)F"
```

On POSIX, keep mode 0600 on the journal. Retain the same key and operation ID across restarts. Never delete an uncertain journal to retry a purchase.

After HTTP 202, use `client.inspect(operationId)` to read the settlement. A pre-broadcast denial can include `error` and `broadcast: false`. `SPONSOR_DENIED` means the server confirmed denial but did not record a specific reason. A missing transaction ID alone does not establish denial. A review result never authorizes an automatic second payment. Respect Retry-After on HTTP 429.

## Buyer recovery and messages (M14.10, after 0.1.2)

Use the same operation ID and journal. During reconciliation, `wait` polls status only while delivery is ungranted, there is no incident and the server explicitly disallows resumption. It honors Retry-After and stops scheduling polls after two minutes per call. A longer delay returns pending immediately. An abort stops polling and leaves the payment intact. An in-flight request may still finish. Only a fresh confirmed status with sufficient depth and permission can trigger a claim.

```js
import { explainBuyerError } from '@tollguard-stacks/sdk/buyer'

function describe(result) {
  if (result.status === 'delivered') return 'Recurso entregado.'
  if (result.status === 'pending') return 'Pago pendiente. Conserva el identificador.'
  const { message, guidance, code } = explainBuyerError(result)
  return message + ' ' + guidance + ' (' + code + ')'
}
```

The helper accepts a code, a review or rejection, a failed inspection with an error code, or an SDK Error. It returns local Spanish text, an action category and `automaticRepayment: false`. Unknown strings map to UNKNOWN_ERROR. Use `textContent` for display. Keep the raw exception and journal out of logs. If present, respect `retryAfterMs` before another query. A retry delay is never permission to submit another payment. A server 409 PAYMENT_REPLAY and a local ALREADY_DELIVERED are distinct. Neither returns the resource again.
