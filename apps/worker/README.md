# Standard and Strict observation and delivery

[M08](../../docs/strict-http.md) adds the validation of the settle call and of the G1 consumption event. The sequence below describes Standard.

The observer and the [sponsorship worker](../../packages/sponsorship/README.md) run separately. The first one only makes HTTP reads on testnet. To start it locally from the root, with Node 24 and Docker running:

```sh
pnpm db:up
pnpm build
TOLLGUARD_TESTNET_NODE=https://api.testnet.hiro.so pnpm start:observer
```

It uses the local PostgreSQL worker role and does not require the transaction encryption key, a wallet or enabling broadcast. This role also has M04 permissions. For public operation, separate credentials and permissions. Run `pnpm test:db` to reproduce the flow without funds or access to the public node.

## What authorizes a delivery

1. Take the persisted txId and terms. Query the tip of the node and check it against the indexed block at the same height. The pilot requires testnet, a block age of up to 120 seconds and a future clock tolerance of 30 seconds.
2. Verify the transaction bytes with the origin and sponsor signatures, nonces, fee, network, contract, postconditions and memo Q. Compare the txId and require a successful call to transfer with result (ok true) and a single fungible event of the expected asset with the exact payer, recipient and satoshis. Query the [Hiro events](https://docs.hiro.so/en/apis/stacks-blockchain-api/reference/transactions/get-principal-ft-transfers). An aborted transaction can still consume the fee.
3. Verify canonical inclusion and the hash and index links up to the tip. Check the tip again at the end. Calculate the inclusive Stacks depth. The offer threshold is 2 by default or an explicit 1. The observation expires 30 seconds after the start of the read, according to PostgreSQL.
4. Save the cursor, projection and history per payment in one transaction. A late revision is discarded. The same observation renews the validity. Up to 12 links are processed per pass, and the inclusion and the last 64 descendants are kept. If the saved cursor already covers the depth with links and the tip is more than 12 blocks ahead, the most recent blocks are read in pages of 30 and the purchase catches up in one pass. Up to 64 blocks, the whole stretch is linked to the cursor. Beyond that, only the last 64 are linked: this is the only exception to step 3, and the stretch in between is backed by the inclusion and the last saved block, both checked as canonical in the same pass. If the tip changes during the read, the pass does not advance (`TIP_CHANGED`) and the next query retries it. During the reconstruction, delivery is blocked. A fork goes back to the last common ancestor that was kept. If the inclusion changes, a full new verification is required. A payment lost after the reservation leaves a persistent incident.
5. The merchant queries the status and lets the buyer resume with a new HTTP signature. The server calls `deliverStandard({base, credential, payId, url, proof}, handler)` from `@tollguard-stacks/sdk`. Set base to the merchant's authenticated internal prefix, url to the canonical external URL and proof to the headers of the GET request. Keep credential and the reservation token inside the backend. The handler returns a Response 200 that is held in memory before marking served.

## Internal API

Routes relative to `/internal/v1/{operatorId}/{merchantId}`. All of them require the server credential. The buyer routes also require the proof of the purchase.

| Route | Result |
|---|---|
| GET /buyer/payments/{payId} | Status, depth, validity, incident and canResume. The merchant forwards the signed status query. |
| POST /buyer/payments/{payId}/delivery | JSON body with url and the resume proof in headers. Exclusive reservation with a token and a receipt. 409 if confirmation is missing or a reservation already exists. |
| POST /payments/{payId}/finish | JSON body with token and outcome, served or uncertain. It can only be closed once. |

The reservation and the observer's publication are serialized by payId. A reservation left open for 30 seconds appears as uncertain and stays blocked. A network or handler failure requires reconciliation. The guarantee is **at most one execution**. Receipt of the body by the client is outside that guarantee.

## Pilot limits

Polling uses one trusted provider for the index and the tip. It keeps watching payments that were already delivered. Measure quotas, retention and history before scaling. Do not enable deliveries after restoring an earlier copy without reconciling the reservations against an independent audit. [M06](../../docs/standard-http.md) integrates Express and Hono with immediate delivery or a 202 and resumption. The public sponsored payment is still pending.
