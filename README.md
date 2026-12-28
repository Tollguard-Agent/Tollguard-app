# Tollguard

Tollguard charges for access to HTTP resources with sBTC on Stacks. A protected route answers `402 Payment Required` with an x402 v2 offer. The buying agent signs the sBTC payment, a sponsor pays the STX fee, and the API delivers the resource once, after the payment confirms on chain. A reused payment gets `409 PAYMENT_REPLAY`. The buyer needs no API key and no STX.

**M1 · Stacks testnet.** [Release v0.1.3](https://github.com/Tollguard-Agent/Tollguard-app/releases/tag/v0.1.3) publishes four packages to npm. The [M1 compliance matrix](docs/M1.md) links each deliverable to its evidence.

## See it live

| Site | What it shows |
|---|---|
| [tollguard.dev](https://tollguard.dev) | The product website. |
| [app.tollguard.dev](https://app.tollguard.dev) | The ledger of the four pilot purchases, with links to the testnet explorer. |
| [demo.tollguard.dev](https://demo.tollguard.dev) | The price of a protected route. Try `curl -i https://demo.tollguard.dev/agent-pass`. |
| [sandbox.tollguard.dev](https://sandbox.tollguard.dev) | A test Agent Pass for 125 sats, on sale during announced windows. The first one runs until December 28, 2026 at 03:14 UTC. After that, you can still see the price, check a purchase and recover it. |

## Install

| Package | Role |
|---|---|
| [`@tollguard-stacks/express`](packages/express/README.md) ([npm](https://www.npmjs.com/package/@tollguard-stacks/express)) | Charge for an Express 5 route. |
| [`@tollguard-stacks/hono`](packages/hono/README.md) ([npm](https://www.npmjs.com/package/@tollguard-stacks/hono)) | Charge for a Hono route. |
| [`@tollguard-stacks/sdk`](packages/sdk/README.md) ([npm](https://www.npmjs.com/package/@tollguard-stacks/sdk)) | Buy from a Node agent. The wallet only signs, each purchase has its own key, and an encrypted SQLite journal lets the agent recover after a restart. |
| [`@tollguard-stacks/protocol`](packages/protocol/README.md) ([npm](https://www.npmjs.com/package/@tollguard-stacks/protocol)) | Clarity terms, HTTP signing and sponsored transactions. The other packages build on it. |

```sh
npm install express@^5.1.0 @tollguard-stacks/express   # sell with Express
npm install hono@^4.10.0 @tollguard-stacks/hono        # sell with Hono
npm install @tollguard-stacks/sdk                      # buy
```

The Express, Hono and SDK guides each include an example that runs without a wallet or funds. To charge or pay on testnet, follow the [integration guide](docs/integracion.md).

## Payment options

| Choice | Options |
|---|---|
| Who pays the STX fee | **Managed:** a sponsor run by Tollguard. **BYOS** (bring your own sponsor): one run by the seller. |
| What stops a reused payment | **[Standard](docs/standard-http.md):** the facilitator's delivery record. **[Strict](docs/strict-http.md):** that record and a Replay Guard contract on chain. |

Contracts on testnet:

- Replay Guard G1: [`ST3DPMSMFWHG1233S039A2R2JQBJWR6B6455M888B.replay-guard`](https://explorer.hiro.so/txid/ST3DPMSMFWHG1233S039A2R2JQBJWR6B6455M888B.replay-guard?chain=testnet)
- Settlement V1: [`ST3DPMSMFWHG1233S039A2R2JQBJWR6B6455M888B.settlement-v1`](https://explorer.hiro.so/txid/ST3DPMSMFWHG1233S039A2R2JQBJWR6B6455M888B.settlement-v1?chain=testnet)

V1 was enabled for Strict payments from block 1,375,870 to block 1,385,869. The recorded Strict payments ([Managed](evidence/m1/m09-strict-managed.json) and [BYOS](evidence/m1/m09-strict-byos.json)) fall in that range. New ones need another Settlement writer. The [contracts guide](contracts/README.md) explains how a new version replaces the old one while the Replay Guard keeps the history.

## Scope of M1

- Stacks testnet and sBTC. Testnet tokens have no monetary value.
- `GET` routes with a fixed path and no query parameters.
- The operator of the facilitator registers each seller and route.
- A sponsor handles one payment at a time. A second buyer gets `SPONSOR_BUSY`, is not charged and can try again.
- A purchase is delivered at most once. If the connection drops while the response is on its way, asking again does not return a second copy, and the seller resolves the case.

## Repository

| Folder | Responsibility |
|---|---|
| `packages/` | The four npm packages, plus [storage](packages/storage/README.md) (PostgreSQL, migrations and isolation per merchant) and [sponsorship](packages/sponsorship/README.md) (payment validation, testnet reads and the mTLS connection to each sponsor's signer). |
| [contracts](contracts/README.md) | Replay Guard G1, Settlement V1 and V2, succession simulation and cost measurements. |
| `apps/api/` | Facilitator: offers, admission and authenticated status. |
| `apps/signer/` | Isolated signing authority with local control of STX and nonces. |
| [apps/worker](apps/worker/README.md) | Attempt coordination, broadcast, recovery and the observer that verifies payments on chain. |
| [apps/dashboard](apps/dashboard/README.md) | Testnet ledger, private inspection through the SDK and JSON export. |
| [apps/demo](apps/demo/README.md) | Price page and merchant Worker of demo.tollguard.dev. |
| [apps/sandbox](apps/sandbox/README.md) | Public sandbox with managed sponsorship and its [evidence](evidence/m14/README.md). |
| [infra](infra/README.md), `migrations/` | Amplify, Cloudflare, nginx and Docker configuration, and the database of the hosted API. |
| [evidence](evidence/m1/README.md) | Recorded output for each M1 criterion. |
| `tests/`, `scripts/` | Test suite, and the tools for releases, evidence and the dependency inventory. |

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

- `pnpm test` builds and runs the suite without a database.
- `pnpm test:db` needs Docker and leaves the database running. `pnpm db:up` restarts it.
- `pnpm start` runs the local facilitator and needs that database. Check `http://127.0.0.1:3000/health`. The [offer and status routes](packages/storage/README.md) require backend permissions, and buyers check their status through the merchant.
- `pnpm dashboard` opens the ledger on your machine.

Broadcasting to testnet is off by default. The public Devnet key vector is for simulation only: never use it on a public network. Keep secrets and signing material out of the repository, the build artifacts and the dashboard's browser.

## Documents

[Integration guide](docs/integracion.md) · [Evidence](evidence/m1/README.md) · [Architecture](docs/architecture/README.md) · [M1 technical decisions](docs/architecture/06-implementation.md) · [Dependencies](docs/OSS.md) · [npm release process](docs/npm-release.md) · [Name and redirect](MIGRATION.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md) · [Apache-2.0 license](LICENSE)

The architecture documents, the M09 and M10 reports and the npm release process, all under `docs/`, are still in Spanish.
