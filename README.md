# Tollguard

Tollguard charges for access to HTTP resources with sBTC on Stacks. A protected route answers `402 Payment Required` with an x402 v2 offer. The buying agent signs the sBTC payment, a sponsor pays the STX fee, and the API delivers the resource once, after the payment confirms on chain. A reused payment gets `409 PAYMENT_REPLAY`. The buyer needs no API key.

Standard and [Strict](docs/strict-http.md) settlement support Managed and BYOS sponsorship with explicit configuration. The local facilitator keeps offers in PostgreSQL; tests use an in-memory simulator. Public test broadcasting is off by default. The [observer](apps/worker/README.md) verifies payments and releases the delivery immediately or on resume.

**M1 · Stacks testnet.** [Release v0.1.3](https://github.com/Tollguard-Agent/Tollguard-app/releases/tag/v0.1.3) publishes four packages to npm. The [M1 compliance matrix](docs/M1.md) links each deliverable to its evidence.

| Package | Role |
|---|---|
| [`@tollguard-stacks/sdk`](packages/sdk/README.md) | Buyer SDK for Node: sign-only wallet, per-purchase keys and a private SQLite journal for recovery. |
| [`@tollguard-stacks/express`](packages/express/README.md), [`@tollguard-stacks/hono`](packages/hono/README.md) | Seller middleware: [Standard HTTP charging](docs/standard-http.md), status and single delivery with x402 v2. |
| [`@tollguard-stacks/protocol`](packages/protocol/README.md) | Clarity terms, HTTP signing and local sponsored transactions. |

Testnet contracts: Replay Guard G1 `ST3DPMSMFWHG1233S039A2R2JQBJWR6B6455M888B.replay-guard` and Settlement V1 `ST3DPMSMFWHG1233S039A2R2JQBJWR6B6455M888B.settlement-v1`. With [Model A](docs/architecture/02-contracts.md) a new Settlement version can replace the old one while the shared Replay Guard keeps the history. The [M07 rehearsal](contracts/README.md) covers the version change, rotation and rollback on Simnet.

Run `pnpm dashboard` to browse the four pilot purchases on testnet. Its [private inspection](apps/dashboard/README.md) connects to the agent's SDK. The demo needs no buyer credential. The [public sandbox](apps/sandbox/README.md) sells a test Agent Pass with managed sponsorship during announced windows.

## Repository

| Folder | Responsibility |
|---|---|
| `contracts/` | Replay Guard G1, Settlement V1 and V2, succession simulation and cost measurements. |
| [packages/protocol](packages/protocol/README.md) | Clarity terms, HTTP signing and local sponsored transactions. |
| [packages/sdk](packages/sdk/README.md) | Buyer SDK for Node, sign-only wallet, per-purchase keys and SQLite recovery. |
| `packages/express/`, `packages/hono/` | [Standard HTTP charging](docs/standard-http.md), status and single delivery with x402 v2. |
| [packages/storage](packages/storage/README.md) | Local PostgreSQL, migrations and per-merchant isolation. |
| [packages/sponsorship](packages/sponsorship/README.md) | Payment validation, testnet reads and the mTLS connection to each sponsor's signer. |
| `apps/api/` | Internal facilitator with Standard offers, admission and authenticated status. |
| `apps/signer/` | Isolated signing authority with local control of STX and nonces. |
| `apps/worker/` | Attempt coordination, broadcast, recovery and canonical observation. |
| [apps/sandbox](apps/sandbox/README.md) | Agent Pass on Stacks testnet with managed sponsorship and [M14 evidence](evidence/m14/README.md). |
| [apps/dashboard](apps/dashboard/README.md) | Testnet ledger, private inspection through the SDK and JSON export. |
| `infra/` | Environment design and infrastructure tests. |

[Architecture](docs/architecture/README.md) · [06 · M1 technical decisions](docs/architecture/06-implementation.md) · [Integration guide](docs/integracion.md) · [npm release process](docs/npm-release.md) · [Evidence](evidence/m1/README.md) · [Dependencies](docs/OSS.md) · [Name and redirect](MIGRATION.md) · [Apache-2.0 license](LICENSE) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

The READMEs, the M1 matrix, the dependency inventory, the evidence guides and the integration guides are in English. The other documents under `docs/`, including the architecture and the milestone reports, are still in Spanish.

## Development

Use Node.js 24, pnpm 10.14.0 and Clarinet 4.3.0. From the repository root run:

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm check:brand
pnpm test
pnpm contracts
pnpm test:db
pnpm inventory
pnpm start
```

`pnpm test` builds and runs the suite without a database. `pnpm test:db` needs Docker and leaves the database running; `pnpm db:up` restarts the environment. With the API running, check `http://127.0.0.1:3000/health`. The [offer and status routes](packages/storage/README.md) require backend permissions. The buyer's status check goes through the merchant adapter.

The public Devnet key vector is for simulation only. Never use it on a public network. Keep secrets and signing material out of the repository, the build artifacts and the dashboard's browser.
