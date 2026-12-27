# Agent Pass · Stacks testnet

Check [the public policy](https://sandbox.tollguard.dev/v1/sandbox) before signing. A purchase requires `accepting` and `broadcast` to be true and an `until` date in the future. The date applies to new purchases. The status and the recovery of earlier operations remain subject to the validity of the merchant's permission.

At the root `/`, a request whose `Accept` starts with `text/html` and that carries no `tollguard-*` or `payment-signature` headers receives a static cover page in English, without querying the API. The SDK, `curl` and every other request receive the same JSON responses.

## Demonstration without payment

From the monorepo, with the dependencies installed and the window open, run

```sh
pnpm build
curl -i https://sandbox.tollguard.dev/agent-pass
node --use-system-ca apps/signer/check-cloud.mjs public
```

The first GET answers 402. The SDK requests offers with two ephemeral addresses and caps below the price. It must return LIMIT_EXCEEDED, and each repetition of the same HTTP proof must receive 409. The rehearsal disables wallet signatures.

## Pilot purchase

The buyer uses their own Stacks testnet wallet, an sBTC balance and one temporary delivery key per purchase. No API key is needed. The policy set in [cloud.json](../../infra/sandbox/cloud.json) requires 125 sats per Agent Pass, Standard Managed and two confirmations. The merchant keeps its credential in Cloudflare.

The pilot agent uses an encrypted local journal and the preconfigured test wallet. Only run `node --use-system-ca apps/signer/demo-agent.mjs buy 001 cloud` with authorization to spend and a new journal. If there is any doubt about the response, keep the journal and query the status of the same operation. The demonstration that was already run can be checked without paying again.

```sh
node --use-system-ca apps/signer/demo-agent.mjs status 002 cloud
```

Operation 001 was rejected without broadcast. Operation 002 ended as served. For any future purchase, once it is confirmed and its delivery is pending, replace `status` with `resume` only once. The agent checks the cache headers, the receipt, the delivery and the refusal of a second attempt. It stores the pass outside Git. With a delivery already served, use `verify` to check the refusal without signing another payment. The agent commands use the private configuration of the pilot. An external buyer should use the SDK and their own wallet.

## Operation

- The merchant Worker sends the proof to the private Sandbox entry of the API. The API authenticates the merchant and applies limits per pseudonymized IP and global limits in Amplify. The public route of the M09 pilot keeps its own configuration.
- PostgreSQL keeps the order, the reservation and the single delivery permission. The coordinator is assigned per network and wallet. An alarm processes the reservation, and a task every minute recovers lost notices. The sponsorship key lives in the signer's private Worker, with a protected local copy from the pilot. The observer validates the sBTC transaction and its blocks before granting the delivery.
- Each SQLite journal enforces 10,000 microSTX per payment, 50,000 per day and two purchases per payer and UTC day. The fee includes a 10% margin over the estimate, rounded up and limited to 10,000 microSTX. On December 21 the M13 purchase and its fee of 479 microSTX are deducted. The nonce starts at zero with the new wallet.
- If the signing acknowledgment fails, the journal is queried. For an uncertain submission, the txid is observed. Never delete a reservation or rebroadcast by hand to clear a queue. An ambiguous case may require manual reconciliation.
- To pause, disable `accepting` in this merchant's sandbox_routes row. Keep the journals, the observation and the recovery route. The automatic closing in migration 20261221033000 prevents issuing offers, admitting, starting a signature or starting a broadcast after 168 hours. Do not renew the window with a redeployment.
- M13 is retired. Keep the local processes of the old sponsor turned off. Its historical data stays separate. The Mac only takes part when it acts as the pilot buyer.

## Script for recording the real case

1. Show the price with GET /agent-pass and the refusal of a cap of 124 sats with the public rehearsal.
2. Open the [purchase evidence](../../evidence/m14/cloud-purchase.json). The buyer's SDK signed the payment of 125 sats. The sponsor paid 459 microSTX for the fee.
3. Show the [transfer in the explorer](https://explorer.hiro.so/txid/0xda3eb7cb404cea7c522be138cf24d321d2a606a57ec637aba19e925b91b38d39?chain=testnet) and the two confirmations recorded when the pass was granted. The evidence is historical.
4. On the pilot machine, run `node --use-system-ca apps/signer/demo-agent.mjs verify 002 cloud`. The live check must show served and PAYMENT_REPLAY with HTTP 409. When the chain data is more than 30 seconds old, the status may show reconciling during the update. Query the status again. A delivery proof expires seven days after the operation closes.

The agent allows moving from a failed attempt to the next one only if the signed query confirms failed with no txid, no incident and no delivery. Keep the same journal. To record this purchase, avoid running buy again.

## M14.9 · Diagnosis without rebroadcast

From the operations machine, with the sponsor credentials of the environment, run `node --use-system-ca apps/sandbox/trace.mjs production <payId>` or replace production with preview. The command queries the sandbox attempt without signing, reserving or broadcasting. The PostgreSQL events start with migration 20261221043000. Earlier attempts may have no history.

In Cloudflare Workers Logs, search for the payId in the API, the coordinator, the signer and the observer. The application events include the stage, an allowed code and, when it applies, the fee. The automatic logs per invocation stay off to avoid recording requests. The checks that come before a payId is created do not generate an attempt history.

The API quotes once per admission. PostgreSQL sets the fee with a 10% margin and a cap of 10,000 microSTX. The coordinator and the signer check the balances, the nonces and the limits again without a new quote. If a new price is required, a signed operation is not modified.

A denial before broadcast returns failed, error and broadcast set to false in the authenticated status. SPONSOR_DENIED keeps the uncertainty about the historical reason. After an uncertain signature or broadcast, the reservation is kept until it is reconciled. Do not infer a rejection from a missing txId. An error does not authorize another purchase.
