# M04 · Standard sponsorship on Stacks testnet

The payer authorizes the full sBTC transfer and an independent wallet covers the STX fee. Managed uses Tollguard's signer. BYOS uses the owner's signer, even in an installation without managed services. Both run the same open software. The offer fixes the principal, the mode, the recipient and the terms. There is no automatic substitution and no support for Self-Paid in M1.

## Local rehearsal

With Docker, OpenSSL, Node 24 and the monorepo installed, run `pnpm test:db`. The test starts the SDK, an internal API, PostgreSQL, the worker and an HTTPS signing server with ephemeral certificates and wallets. The node is simulated and the failures are deterministic. The test removes only its own rows and temporary files. The local volume stays active.

To check against the provider, after building run `node --use-system-ca apps/signer/test/testnet.mjs`. It reads public data and estimates a fee with a synthetic unsigned call. Broadcast is blocked. It does not require a funded wallet.

## Boundaries and permissions

1. The merchant forwards the purchase proof to the [facilitator](../../apps/api/src/facilitator.ts) using POST on `/internal/v1/{operatorId}/{merchantId}/buyer/payments/{payId}`. The JSON body contains only `url`, the exact public HTTPS URL of the resource. Pass the server credential in Authorization and preserve the headers of the signed GET request. The API verifies the merchant, the URL, the temporary key, the HTTP nonce, the offer retrieved from PostgreSQL and the payer's sponsorable transaction.
2. [Admission](../storage/src/admission.ts) checks the payer's liquid sBTC, the sponsor's STX, nonce availability and the estimated fee. It answers 202 only after persisting the attempt, the encrypted authorization and the reservation. The SDK queries the status with a new proof. A 202 can still end in a denial by the signer.
3. The [worker](../../apps/worker/src/index.ts) claims an attempt with a generation and a 60-second deadline, checks the permissions in force and resolves the route by operator, mode and sponsor. The merchant never supplies a signing URL. The connection uses mTLS, a trusted CA and the client certificate fingerprint pinned in the signer.
4. The [signer](../../apps/signer/src/index.ts) validates the bytes again, limits the recipient per merchant, checks both balances, the fee and the nonces, and reserves its nonce in SQLite before signing. Only the signer receives the sponsor's key. Keep a single durable database per dedicated wallet. Do not share that address with other senders. Only one economic operation can stay open per sponsor.
5. The worker verifies the final signature and compares the origin bytes with the original ones. It persists the txId and the encrypted final bytes before broadcasting. Only the worker has the broadcast option. Observing inclusion in M04 serves to account for STX. [M05](../../apps/worker/README.md) validates the transfer, ancestry, confirmations and reorganizations before delivering content.

## Budgets

[Migration 004](../storage/migrations/004_sponsorship.sql) requires an enabled row in sponsor_routes for the credential in force, operator, merchant, address and mode. Set max_fee in microSTX and keep delegation_id stable during rotations. The permission to read or to issue offers does not, by itself, authorize paying fees.

Configure in sponsor_limits a positive daily maximum for each of the following rows. A missing limit prevents admission.

| kind | subject |
|---|---|
| wallet | Exact principal of the sponsor wallet |
| merchant | operatorId followed by a colon and merchantId |
| delegation | operatorId followed by a colon and delegation_id |

The facilitator locks the three scopes in order, reserves the exact fee proposed for the signature and requires that it does not exceed the route maximum. If the estimate goes up before signing, the signer rejects the order. A budget counts the fees of the UTC day of the reservation and every open reservation, including those from earlier days. The wallet keeps its own limit on the UTC date of the signature. Aborted transactions that consume a fee also count. Do not add up the three limits as if they were three payments.

## Reference operation

The development environment uses the credentials created by `pnpm db:up` in .secrets. Separate the pg-worker role from the pg-app role. The API and the worker use sponsorship-key for the encrypted authorizations. The signer has its own encryption secret, private directory and SQLite file. Use secret managers and separate processes before a public pilot.

| Process | Initial configuration |
|---|---|
| API · `pnpm start` | Without TOLLGUARD_TESTNET_NODE, admission is disabled. For reads, use an HTTPS testnet origin compatible with the node and Hiro APIs. |
| Signer · `pnpm start:signer` | TOLLGUARD_SIGNER_CONFIG points to the owner's JSON. Add `--initialize` only for explicit initialization. Reopen without that option after a restart. |
| Worker · `pnpm start:worker` | TOLLGUARD_WORKER_CONFIG points to the facilitator's JSON. It requires explicit enablement with TOLLGUARD_ENABLE_TESTNET_BROADCAST equal to yes. Do not enable it without authorization, a network review, funding and approved limits. |

The signer JSON contains node, host, port, clientCA, cert, key, clientFingerprint, journal, journalKeyFile, walletKeyFile and policy. The certificate and key fields are private paths. The fingerprint is uppercase hexadecimal SHA-256 with colon separators. journal is an absolute path. journalKeyFile contains 32 bytes in hexadecimal and walletKeyFile contains a testnet key compatible with Stacks.js. The policy carries mode, operatorId, merchants (a map from merchantId to a list of payees), maxFee and daily (decimal strings in microSTX).

The worker JSON contains node and routes. Each route contains mode, operatorId, sponsor, endpoint, ca, cert and key. Give each owner's material only to the signer they control. The worker needs its own client certificates. The [mTLS rehearsal](../../apps/signer/test/sponsorship.test.mjs) shows how to connect components without persistent spending keys.

## Recovery

| Durable state | Behavior |
|---|---|
| queued | The signature has not been requested yet. Revocation or expiry releases the reservation without sending the order. |
| signing | Query the same attempt and digest. If the result was lost after the signature was persisted, recover it. If the signature is uncertain or the owner has no record of the attempt, keep the block and reconcile. |
| signed | Verify authorization, validity, nonce, cost and stored bytes. If the permission changed, keep it in review. |
| broadcasting | Query the txId. If there is no evidence, keep the reservation. Do not generate another transaction or rebroadcast automatically. |
| submitted | Wait for evidence of inclusion and nonce advance, also verified by the signer. |
| spent | Fee accounted for. This mark never grants access to the resource. |
| denied | Final rejection before signing, with no spend. The payId keeps its history. |
| review | Requires human review. Do not delete the queue or release the reservation because time has passed. |

Before admitting, the facilitator answers 422 PAYER_INSUFFICIENT_SBTC or 503 SPONSOR_INSUFFICIENT_STX without creating an attempt. The signer repeats the checks and can deny after the 202 if the balance changed. To reconcile an uncertain attempt, see [M09.1](../../docs/M09.1.md). Tell these cases apart from exhausted limits, an unreachable provider, a changed fee or a nonce in use. Never record bodies, usable signatures or secrets.

Technical references for the [available sBTC balance](https://docs.stacks.co/learn/sbtc/clarity-contracts/sbtc-token), [Hiro nonces](https://docs.hiro.so/en/apis/stacks-blockchain-api/v1-to-v3-migration) and the [Stacks RPC](https://github.com/stacks-network/stacks-core/blob/main/docs/rpc-endpoints.md).
