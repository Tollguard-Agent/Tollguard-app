# M14 · Closing the public sandbox on Stacks testnet

The pilot completed a Standard purchase with managed sponsorship and a single delivery on December 21, 2026. New purchases were open for 168 hours, until December 28 at 03:14:22 UTC. For the current state, see [the merchant policy](https://sandbox.tollguard.dev/v1/sandbox). The [demo guide](../../apps/sandbox/README.md) includes a check that spends nothing.

| Milestone | Result and evidence |
| --- | --- |
| M14.1 | [PostgreSQL migration](amplify-m14-1.json) in us-east-2. The three identities of the previous pilot received ACCESS_DENIED in both environments. |
| M14.2 | [Independent merchant](sandbox-merchant.json) with test offers and closed admission. The quoteOnly and broadcast values in that file belong to that stage. |
| M14.3 | [Coordinator](../../apps/worker/coordinator/worker.mjs) with SQLite reservations per wallet, alarms and recovery of lost responses. |
| M14.4 | [Private signer](../../apps/signer/cloud-authority.mjs) with a dedicated wallet and an independent journal. The sponsor paid 459 microSTX with nonce 0. |
| M14.5 | [Observer](../../apps/worker/coordinator/observer.mjs) with validation of the canonical transfer and two confirmations before delivering. |
| M14.6 | [Merchant API](../../apps/worker/cloudflare/cloud-api.mjs) and [public Worker](../../apps/sandbox/worker.mjs). The buyer uses the SDK and a temporary key, without an API key. |
| M14.7 | [Failure and limit tests](../../packages/protocol/test/cloud.test.mjs), [isolation per merchant](../../infra/amplify-api/test-sandbox.mjs) and [pilot CI](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/50720469502). |
| M14.8 | [Purchase, summarized receipt and tunnel removal](cloud-purchase.json). The delivery returned 200 and the repeated attempt returned 409 PAYMENT_REPLAY. |

## Reconciliation

The [earlier M13 payment](../m13/agent-pass.json) consumed one purchase and 479 microSTX on the same UTC day. Both M14 journals count that use during the transition day. With the new payment they add up to 938 of 50,000 microSTX and two purchases for the pilot payer. The two sponsorship wallets keep independent nonces.

The first M14 request was denied with no txid and no spend. The exact reason was not recorded. The second one produced [a transfer of 125 sats in block 1379177](https://explorer.hiro.so/txid/0xda3eb7cb404cea7c522be138cf24d321d2a606a57ec637aba19e925b91b38d39?chain=testnet). The payer's balance went from 9,125 to 9,000 sats. After a 503 on status, the asynchronous update returned 200 with reconciling and later confirmed with 13 confirmations. The delivery stayed at served.

The records describe historical tests. Closing the window prevents new purchases. The service permissions have their own expiry. The files contain public identifiers and the digest of the pass. The buyer's key, the private journals and the content of the pass stay out of Git.

## M14.9 and M14.10 · Team buyer

[Lucas summary](lucas-0.1.2.json) · [Transaction](https://explorer.hiro.so/txid/0xadad5403ec320a77cbbacce8d35f2b73fe9beac8bd4ffd2d492ade293783a0d4?chain=testnet) · [Release tested](https://github.com/Tollguard-Agent/Tollguard-app/releases/tag/v0.1.2)

On December 21, 2026 Lucas's wallet paid 125 sats on testnet. The internal trace by payId and the transaction agree on the txId, the sponsor nonce 1 and the fee of 946 microSTX. The previous attempt was denied before broadcast. Its specific reason is still unknown.

The buyerReport section summarizes section 8 of the buyer report. On Windows with Node 24.12.0, Lucas recorded 182 unit tests passed, 10/10 at level 1 and 9/9 at each of levels 3 and 4. Lucas observed 200, confirmed and served when recovering the same operation. The SDK stopped a second local attempt without HTTP. The server refused another signed request with 409 PAYMENT_REPLAY. The chain proves the sBTC movement. The delivery and the replay are attributed to the buyer report. The original JSON and the video are not included here.

The recovery was done with resume in 0.1.2 after SETTLEMENT_UNCERTAIN. The M14.10 change to waiting is tested in [local regressions](../../packages/sdk/test/buyer.test.mjs). This historical purchase does not certify the version in development.

[Extract of the M14.10 regressions](m14-10-tests.log), run with `pnpm test` on macOS. Of 112 tests, 111 passed and the native Windows ACL check was skipped. No other purchase was made and the buyer's test set was not repeated. The reconciliation and error tests use a simulated transport, with an origin signature and a local journal.

## Team purchase with version 0.1.3

[Lucas's original evidence](lucas-0.1.3.json) · [Transaction](https://explorer.hiro.so/txid/0x5cc30928f9c6b03a8ce1df4f913f1aa51c28b0ed238ba82c463dc02e993bad48?chain=testnet) · [Release tested](https://github.com/Tollguard-Agent/Tollguard-app/releases/tag/v0.1.3)

On December 24, 2026 the same wallet paid another 125 sats on testnet, with SDK 0.1.3 installed from npm on Windows and Node 24.12.0. The sponsor paid 459 microSTX and the buyer's STX balance did not change. The `npm run demo` command of the buyer kit did the whole path in a single run:

1. An anonymous GET received 402 with `private, no-store` and Vary.
2. A cap of 124 sats was refused with LIMIT_EXCEEDED, without reading nonces or signing.
3. With a single wallet signature, the status went through pending, submitted, included with one confirmation and confirmed with two.
4. The delivery answered 200 with `private, no-store` and Vary, and the status ended at served.
5. The SDK stopped a second attempt with ALREADY_DELIVERED, without HTTP. The server refused another signed request with 409 PAYMENT_REPLAY.

The JSON is the file written by the kit, without the preview of the pass. The chain proves the sBTC movement and the fee. The states, the delivery and the replay are attributed to the buyer report. No internal operator trace is included. According to the operator's deployment record, the observer in service matched commit [7c28c58](https://github.com/Tollguard-Agent/Tollguard-app/commit/7c28c58), later than the release. The buyer kit is not part of this repository.

## First purchase with version 0.1.3

[Record](lucas-0.1.3-2026-12-21.json) · [Transaction](https://explorer.hiro.so/txid/0x3fc4750a7ea04e85091efbd3b12016279194c395f0be705ebfa468dee7094d35?chain=testnet)

On December 21, 2026 at 21:04 UTC, soon after the release, the same wallet paid 125 sats with SDK 0.1.3 from npm. The sponsor paid 511 microSTX and the buyer's STX balance did not change. The delivery answered 200 with `private, no-store` and the status ended at served. The SDK stopped a second attempt with ALREADY_DELIVERED, without HTTP, and the server refused another signed request with 409 PAYMENT_REPLAY.

The JSON is an extract of the buyer's record of that day, in the same format as the December 24 file. It leaves out the preview of the pass and the data of earlier operations. The [payment index](../m1/payments.json) includes this payment since December 30.
