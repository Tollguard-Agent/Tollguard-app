# Managed Standard pilot on testnet

The M09 merchant has a policy for `https://merchant.example/m09-standard`, 125 sats of sBTC, depth 2 and a maximum of 10,000 microSTX per operation. The example domain corresponds to the pilot's local transport. The initial daily limit of each scope is also 10,000 microSTX. The spending of the previous pilot must be reconciled before admitting payments.

## Testnet production

- `GET https://api.tollguard.dev/health` shows the network and the block. It does not prove connectivity.
- `GET /ready` requires the bearer of the merchant server and verifies the session, role, operator, merchant and permissions of the three services against Amplify. The merchant credential never goes to the buyer.
- `GET /internal/v1/{operatorId}/{merchantId}/policy` returns the local configuration of the pilot. The payment routes return 503 BROADCAST_DISABLED before reading the request. There is also no issuance permission, no writes and no enabled route in the database.
- The API delegates balance, nonce and fee queries to the private sponsor Worker. The observer queries the Stacks testnet node and verifies the transaction, the sBTC receipt and the canonical blocks before saving the evidence. The operator requests the observations during the purchase or recovery. There is no cron and no signing in Cloudflare.
- The local process queries Amplify through outbound connections. The signer is a child process on loopback with mTLS, the M09 SQLite journal and an authorization bound to the pay-id and the commitment. It shares the machine and system user with the operator. This does not imply physical isolation. Keep the machine on during the test.
- Recovery uses a fourth local identity with no path to sign or broadcast, and the same journal. A signed attempt with an uncertain result requires reviewing the chain and the journal. Do not delete the purchase record or repeat the submission.
- The signer's daily limit went back to 10,000 microSTX after the two launch purchases. The Amplify route keeps 10,000 per operation and per day.

## Rehearsal without signing and pilot run

1. Verify the local configuration with `node apps/signer/edge-window.mjs check`. Run `node --use-system-ca apps/signer/edge-pilot.mjs check` to check the authenticated preflight GET, the node and the journal over mTLS. It generates an ephemeral proposal without registering it as an offer.
2. Only with payment authorization, open the window with `TOLLGUARD_APPROVED_WINDOW=m09-standard-125 node apps/signer/edge-window.mjs open`. The grant expires after 15 minutes. Use `TOLLGUARD_ENABLE_TESTNET_BROADCAST=yes node --use-system-ca apps/signer/edge-pilot.mjs send-125` only once. The pilot SDK simulates the merchant transport on this machine and uses api.tollguard.dev as the facilitator.
3. After an interruption, recover only with `node --use-system-ca apps/signer/edge-pilot.mjs recover` inside an authorized window. If evidence is missing, review the attempt by pay-id and its lease before continuing. The reservation of an uncertain delivery is never issued again.
4. At the end, even after an error, run `node apps/signer/edge-window.mjs close` and repeat the block checks. Expiry also blocks reads and does not replace the explicit closing.

## Operation

From the root, with Node 24 and the monorepo built, `node apps/signer/provision-edge.mjs preview` and its `production` variant create the identities when each environment is installed, and verify the roles when repeated. Before the first deployment of the Workers, run `node apps/signer/prepare-edge.mjs` to set the pilot's addresses and public key and to create the queue encryption key. The files under `.secrets/edge-<environment>/` are private. Keep the installation markers, do not version these files and do not copy the merchant.json file to the Worker. The grants expire after 30 days. Renew them explicitly before they expire, after validating who owns each identity. Short sessions renew automatically. After an incident, revoke the workload in PostgreSQL and rotate its password and Worker secret.

GitHub triggers the Amplify deployments. The Workers deployment is separate. After reviewing the CI, for each role in the order sponsor, observer, api, use `wrangler deploy --config apps/worker/cloudflare/$role-live.jsonc --secrets-file "$PWD/.secrets/edge-production/$role.json" --no-autoconfig`. Verify /ready and the rejection of payments after each update. If something fails, keep writes disabled and restore the previous version of the affected Worker.

## Preview verification

With Wrangler 4 in PATH or in the WRANGLER variable, run `node apps/signer/run-preview.mjs`. It starts three local Workers in workerd on loopback and uses the remote Auth and PostgreSQL of the infra-amplify-testnet branch. The buyer SDK and the merchant server run the HTTP protocol. The signatures are disposable; the chain and the two confirmations are simulated. Stacks is never queried and nothing is broadcast to it.

The preview tenant is dedicated exclusively to this serial test. Each successful run removes its synthetic purchases so that the test nonce zero can be reused. After an interruption, inspect the state before running `node apps/signer/clean-preview.mjs`, which is limited to the synthetic operator, merchant, credential and resource of preview. Do not run two tests at the same time.
