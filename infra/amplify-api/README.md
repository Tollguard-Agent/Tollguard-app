# Tollguard PostgreSQL on Amplify

The `tollguard-api` application is built from this directory in `us-east-2`.
Each preview branch has its own database. The maintenance page avoids announcing availability before the facilitator is enabled.

The first migration reserves the private schema and checks the permissions.
Do not copy the local migrations without adapting them. AWS prevents creating the roles
`tollguard_app` and `tollguard_worker`. The administrative connection of the CLI
must not be used to serve requests or be distributed to Cloudflare.

Before enabling payments, test in preview the isolation per merchant and
per process, concurrent retries, single consumption and recovery.
Keep the signers separate and broadcast disabled until then.

Amplify looks for Git migrations in `/migrations` at the repository root, regardless of the web root. Check AppliedMigrationNames and query the schema after each deployment.

## Read access in preview

Amplify manages the PostgreSQL roles. Each service identity uses an
authenticated user JWT with a unique `sub` registered by the operator
in `tollguard_private.workloads`. That assignment expires, can be revoked and
is bound to a single operator, merchant and credential hash. Do not trust
the email, user metadata or parameters sent by the requester.
An account created through public sign-up receives no assignment.

| Capability | Data API view | Output |
| --- | --- | --- |
| api | tg_api_status | Observed state, identifier, confirmations and incident. A stale observation moves to reconciliation. |
| observer | tg_observer_due | Up to 32 identifiers pending observation |
| recovery | tg_recovery_due | Up to 32 pending attempts, with sponsor and mode, without a lease in force |

The views apply the invoker's permissions and a security barrier.
The row-level policies validate the subject, the validity of the assignment and
the merchant's read permission on every statement. The tables keep
the private schema without USAGE for the Data API roles. Only the
columns needed to resolve the views are granted to authenticated. The
service_role role bypasses RLS and stays out of the Workers flow.

The table migration adapts the structures and constraints of 001 to 008
from packages/storage. Maintain both paths when the model evolves. The views
do not authorize delivery, signing, offer creation or state changes. Connecting the runtime identities and the services to the write commands is still pending. Revoking a merchant can leave pending observations
that require controlled reconciliation before its permissions are removed.

## Regression test

With local PostgreSQL running through `pnpm db:up`, run
`bash infra/amplify-api/test-roles.sh`. The test creates synthetic roles and
subjects in a local transaction that is rolled back. It runs in the M1 CI.
On AWS, also check access with real preview JWTs, because the
Amplify administrator does not allow SET ROLE. Verify explicitly that
no test records remain before using the branch for another rehearsal.

## Transactional commands

Each POST to `/rest/rpc/tg_<operation>` receives `{"p":{...}}` and runs one
READ COMMITTED transaction. Only the operator can assign `writes_enabled`
to a specific identity. Its initial value is false. Never give the service
JWT to the buyer or the browser. The SECURITY DEFINER functions
set the search_path and explicitly check identity, capability, deadline,
revocation and scope, because the function owner bypasses RLS. None of them
accepts SQL or picks its merchant from client metadata.

| Operation | Identity | Persistence guarantee |
| --- | --- | --- |
| tg_issue | api | The offer must match the active policy. Repeating exactly the same request returns the same pay-id. |
| tg_admit | api | One attempt per payment. Ordered locking of the wallet, merchant and delegation limits. |
| tg_claim | sponsor or recovery | One lease per attempt for 60 seconds. Recovery excludes new attempts. |
| tg_progress | sponsor or recovery | Validates subject, generation and transitions. Recovery cannot start a signature or a broadcast. |
| tg_observe | observer | Validates the revision and the age of the observation, and keeps history and incidents after delivery. |
| tg_reserve | api | Requires a linked payment, enough confirmations and evidence from the last 30 seconds. It stores only the token hash. |
| tg_finish | api | Only the subject of the reservation can close it, with the original token, for 30 seconds. |

The trusted service must validate the HTTP signature, the Clarity commitment,
the Strict signature, the transactions and the balances before sending commands.
The observer verifies the sBTC and G1 evidence outside the transaction.
The database checks the consistency of the attested data. A compromised
service with write permission is considered part of the trust
perimeter. The tests use synthetic data, with no signing or broadcast.

Delivery is **at most once**. Serve only if tg_reserve returns
a new token. After a lost response, a merchant failure or an expired
reservation, keep the reservation and reconcile by hand. An expired reservation
is still stored as reserved and must be read as uncertain. Do not regenerate
the token or deliver again. A network failure can prevent the buyer
from receiving the body even if the reservation was already committed.

### Write tests

* `node infra/amplify-api/test-writes.mjs` uses the Compose image in an
  ephemeral container without network, independent connections and a test HTTP
  server on loopback. The CI stores the output in `amplify-writes.log`.
* `node infra/amplify-api/test-preview.mjs --create-and-remove-preview-fixtures`
  is a manual test with the AWS CLI and psql. It requires authorization to create
  and remove six synthetic users and their data in the preview branch
  infra-amplify-testnet. It uses Data API sessions for the races,
  and administrative access only to prepare, check and clean up the rehearsal.
  If it is interrupted, review the control file indicated under `.cache/`,
  check the identifiers of the rehearsal and remove only that data.

## M14.1 · Sandbox on the shared database

Migration 20261221024500 adds two private tables with RLS and one Data API function. It does not create merchants, users, budgets or spending permissions. The routes start paused. The pilot keeps working with its earlier permissions.

The authenticated gateway calls `tg_sandbox_gate` with `{"p":{"lane":"new","sourceHash":"<64 hex>"}}`. The hash must be an HMAC of the validated IP, calculated by the gateway. The three per-minute counters are independent for `info`, `new` and `resume`. A `limited: true` result requires HTTP 429. With `accepting: false`, block new purchases and keep recovery. The function uses the identity assigned in workloads. It rejects merchant identifiers or credentials in the body.

## M14.2 to M14.8 · Public sandbox

The merchant, the coordinator and the observer have separate identities. Migration 20261221030000 registered the merchant in quote mode. Migrations 20261221031000 and 20261221032000 added recovery per attempt, the dedicated wallet and the admission controls. Migration 20261221033000 opened a window of 168 hours for the environments with verified identities.

To pause the merchant, set accepting to false and keep the sandbox_routes row and its references to sponsor_routes. Keep the observer and the journals running until the pending orders are reconciled. Do not restart the earlier Docker sponsor. See the [operations guide](../../apps/sandbox/README.md) and the [closing record](../../evidence/m14/README.md).

The tests in test-writes.mjs include two merchants with the same operator and credential hash, a shared IP and payer, and parallel admissions. The on-chain nonce is still unique for the whole network. The counters and the purchase quotas belong to each merchant.
