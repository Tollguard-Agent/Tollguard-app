# M1 evidence

## Preliminary local verification

- [SDK, API, Express and Hono](tests.log) · `pnpm test`.
- [Clarinet and Simnet](simnet.log) · `pnpm contracts`.
- [Dependency inventory for the grant review](../../docs/OSS.md) · `pnpm inventory`.

## M01 · Results before the integration

- [Monorepo suite](m01-tests.log) · 24 tests, including four signing combinations without broadcast and a measurement with a loopback proxy.
- [Clarity and TypeScript comparison](m01-clarity.log) · consensus bytes and hash in both modes.
- [Public token query](m01-token.log) · network, height and hash of the code queried with `pnpm check:testnet`. No transfer.
- [Scope and reproduction](../../packages/protocol/README.md). Evidence from local development, before the release SHA.

## M02 · Local persistence test

[PostgreSQL output](m02-postgres.log) from `pnpm test:db`. Two HTTP instances in the same process, independent pools, 32 simultaneous requests and one persisted offer. It includes restarting the instances, a price change, a revocation and an event reassignment. The test leaves payment and delivery exclusion for M04–M06.

## M03 · Buyer and recovery

- [Monorepo suite](m03-tests.log) · 43 tests, 19 of them for the buyer. Local signing with Stacks.js, two processes on SQLite, resuming after a 202, a policy change, a lost key and rejection of ambiguous responses.
- [PostgreSQL integration](m03-postgres.log) · Signed offer and query with two replicas. Rejection of a repeated nonce and of a foreign key. The merchant simulation stops the payment before admitting it.
- [Reproduction and limits](../../packages/sdk/README.md). The tests do not prove testnet settlement or package publication.

## M04 · Standard sponsorship

- [Docker and mTLS tests](m04-postgres.log) · Eight sponsor scenarios and one storage integration. Managed and BYOS with ephemeral keys, deterministic balances, concurrency, an authority restart and lost responses. No public broadcast.
- [General suite](m04-tests.log) · 44 tests, including how the SDK handles the sponsor's STX balance error.
- [Testnet reads](m04-testnet.log) · Check of the available balance types for the payer and the sponsor, nonces, the mempool and the estimate for an unsigned call. The fee value is a sample and varies. The test requires broadcasting to be disabled.
- [Operation and limits](../../packages/sponsorship/README.md) · Development evidence from before the release. It does not prove that an sBTC payment was included or that the resource was delivered.

## Execution record

The parameters of the pilot come from [06 · M1 technical decisions](../../docs/architecture/06-implementation.md). The design rehearsals, the integration combinations and the public runs are kept separate. A new record notes the ID, environment, UTC date, SHA, versions, command, expected and observed results, verdict and attachment hash. The preliminary logs do not prove these tests.

## Sponsorship coverage

Record results following [the SDK matrix](../../docs/architecture/05-integration.md) by settlement mode, fee arrangement, framework and immediate or 202 response. Tell local evidence apart from public evidence. Identify the payer, the effective sponsor, the STX cost and the proof txId for Managed and BYOS. Include the rejection of Self-Paid without asking for a signature. Remove internal identifiers, credentials and delivery proofs.

## M1 attachments

- [x] Public tag, SHA and release. [v0.1.3](https://github.com/Tollguard-Agent/Tollguard-app/releases/tag/v0.1.3), commit `f5fe8da`.
- [x] Previous repository archived as read-only on December 30, 2026, with a notice and a link to this one. [Migration](../../MIGRATION.md).
- [x] Output of `pnpm check:brand` and review of the published packages, documentation and dashboard. The check runs in [M1](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/51701085110) and the [dashboard](https://app.tollguard.dev/) serves the `main` version.
- [x] npm links with version and clean install tests. [0.1.3 packages](../../docs/M11-release.md) and [publication run](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/50886526822).
- [x] Contract addresses and IDs, and links to the public testnet explorer. [G1 and V1](m09-testnet-deployments.json).
- [x] TxId of an sBTC payment signed by the payer, with its link and transfer event. [Eleven payments](payments.json) and [December 24 purchase](../m14/README.md).
- [x] GitHub Actions runs and artifacts from the same SHA. [M1 candidate](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/51689437978) and its artifact on `f856c8c`. [M1](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/51701085110) on `3161f04`, which adds documents, evidence and the script that checks them.
- [x] Docker Compose, nginx and Cloudflare rules, with cache, replay and failure outputs. [M10](m10/README.md) and [Docker output](m11/docker.log).
- [x] OSS inventory regenerated with the final lockfile, and license notices reviewed. [Inventory](../../docs/OSS.md). CI regenerates it and fails if there are differences.

The short video goes with the delivery notice. It shows the 402, the payer's signature, the status, the 200, the refused replay and the explorer.

Each piece of external evidence must include the UTC date, the network, the version, a reproducible command and the result. Remove credentials, cookies, tokens and reusable signatures.

## M05 · Observer and Standard delivery

[General tests](m05-tests.log) and [PostgreSQL](m05-postgres.log) with `pnpm test` and `pnpm test:db`. With real local signatures and a simulated chain, they check depths 1 and 2, invalid receipts, unavailability, expiry, forks, SDK recovery and a lost response. The race on two replicas produces one execution and 99 conflicts. A lost reservation prevents running the resource again.

[Testnet read](m05-testnet.log) with the [M05](../../apps/worker/README.md) adapter. It compared two contiguous blocks and the format of a public event from outside the project. The evidence of our own sponsored payments came later, in the [payment index](payments.json).

## M06 · Express, Hono and x402 v2

[General suite](m06-tests.log) and [HTTP tests with PostgreSQL](m06-postgres.log). Reproduce them with `pnpm test` and `pnpm test:db`. The local servers use Express 5.3.0, Hono 4.13.27 and the Node adapter 1.19.9. The test uses the payment offer and request schemas and the HTTP codecs of `@x402/core` 2.34.0 with Stacks.js 7.8.0. The recorded sizes are bytes of the Base64 values, without the header names.

The tests cover immediate payment with Managed and BYOS, the 202 with a signed query and resumption on the other replica, the rejection of a changed memo, and the competition between immediate delivery and resumptions. They check the private cache and that Vary is preserved even with an earlier public policy. The chain and the submission are simulated. [Guide and compatibility limits](../../docs/standard-http.md).

## M07 · Model A, security and costs

[Simnet](m07-simnet.log) · `pnpm contracts`. It includes 125 checks of the matrix, measurements per call, local Stacks.js signatures and the comparison of Q between TypeScript and Clarity. [Protocol](m07-protocol.log) · `node --test packages/protocol/test/*.test.mjs` after building the monorepo.

Both versions share G1. The tests cover replays in both orders, token failures, pause, exclusive retirement, rotation, revocation, rollback, sealing and an isolated G2 succession with a read failure. The positive results use a simulated sponsor and a test token. The transaction identifiers come from signatures that were not broadcast. Public settlement came later, with the Strict payments [Managed](m09-strict-managed.json) and [BYOS](m09-strict-byos.json). Native reversion by the U05 postconditions has not been tested on a node. See [scope and costs](../../contracts/README.md) and the [local manifest](../../contracts/simnet.json).

## M08 · Strict end to end

[General tests](m08-tests.log), [PostgreSQL integration](m08-postgres.log) and [Clarity regression](m08-simnet.log). Run `pnpm test`, `pnpm test:db` and `pnpm contracts`. The [guide](../../docs/strict-http.md) details the configuration and the limits of the simulation.

The matrix covers Express and Hono, Managed and BYOS, resuming after a rotation, rollback, loss of canonicity and a race of 32 requests. The BYOS cases check on Simnet the balance, the read of G1 and the rejection of the second consumption. They also test the denial of an unknown writer and revocation before signing or broadcasting. The signatures are local. The broadcast and the public chain are simulated.

## M10 · Deliverable 9

[Replay, cache at the origin, nginx and Cloudflare, failures and restoration](m10/README.md).

## M11 · Local candidate

[Dashboard, purchase query, distribution, license and checks](m11/README.md).

## M14.10 · Reconciliation of public payments

[Index of eleven testnet payments](payments.json) with six payments from the pilot and the demo, [M13](../m13/agent-pass.json), [M14](../m14/cloud-purchase.json) and three by Lucas: one with [0.1.2](../m14/lucas-0.1.2.json) and two with 0.1.3, on [December 21](../m14/lucas-0.1.3-2026-12-21.json) and [December 24](../m14/lucas-0.1.3.json). The two debits that N2.9 did not recognize in the old inventory belong to M13 and M14. Lucas's payments come from another wallet. The index lists the documented cases, not the full history of each wallet.

From the root, `node scripts/m1-payments.mjs` checks unique IDs, the amount, the caps and the match with the files. With `--write` it regenerates the index. With `node --use-system-ca scripts/m1-payments.mjs --hiro` it compares the eleven records with the public testnet API, in read mode and without a wallet. On December 30, 2026 at 20:38 UTC, all eleven checks passed for block, canonical result, fee, sponsorship and asset transfer from the payer. The recipient and sponsor identifiers are compared when they appear in the source file. The external check needs network access and stays separate from local CI.
