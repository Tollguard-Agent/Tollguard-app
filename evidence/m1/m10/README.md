# M10 · M1 deliverable 9

Run of December 20, 2026. Each log includes the base revision and SHA-256 digests of the local test and configuration files. The base revision alone does not include these changes. The run used ephemeral signatures, local PostgreSQL, real services from the monorepo and a simulated Stacks node. The nginx and Cloudflare HTTP responses were measured at their respective proxies. There were no new payments on testnet.

| Output | Cases | Check |
| --- | ---: | --- |
| [Origin](origin.log) | 8 | Two reads of the control produce different traces |
| [nginx 1.30.9](nginx.log) | 8 | 8 MISS and 8 HIT on the control, 120 protected BYPASS |
| [Cloudflare](cloudflare.log) | 8 | 8 MISS and 8 HIT on the control, 120 protected DYNAMIC with CF-Ray |
| [Replay and failures](resilience.log) | 17 | Concurrency, signatures, broadcast, observation, delivery and restoration |

## How to read the traces

Each combination of Express or Hono, Standard or Strict, and Managed or BYOS starts a new purchase. The SDK signs for the logical test origin `https://merchant.example`. The transport uses the destination of each rehearsal. The random CSS control is requested twice. For the proxies, both responses must share the origin trace and the second one must be a HIT. On protected routes every trace must be new, with `private, no-store`, the earlier Vary and the payment dimensions.

The run checks the discovery 402, the offer 402, the admission 202, the authenticated status 200, the delivery 200 and four concurrent 409 replays with fresh proofs. After the delivery it checks another client, a conditional GET, a query and the private status without a proof. The content marker and the receipt may only appear in the delivery. The last JSON line of each case requires one signature per party, one simulated broadcast and one execution. The size test uses an invalid synthetic header of 12 KiB (400) and another one byte longer (431). The sizes of valid signatures are recorded separately.

The local races of 32 requests between Express and Hono produce one success and 31 conflicts. The test of 100 requests between two facilitator replicas produces one execution and 99 conflicts. The failures include a lost signing response, a signer restart, an uncertain broadcast, a node that is down, a reorganization and a lost reservation.

The restoration copies only the rows needed for one synthetic operation before the delivery. The service receives 503 while PostgreSQL refuses the connection. The delivery row is recovered from the surviving source, and its link to the transaction is verified before the replica is enabled. The same purchase returns 409. The log records the simulated loss window and the recovery time in milliseconds. This rehearsal depends on external evidence being available. It does not demonstrate a full recovery if both copies are lost.

## Reproduction

With Node 24, pnpm, Docker Desktop, OpenSSL and the local ports 18931 and 18932 free, run from the root:

```sh
pnpm test:m10
```

The command prepares PostgreSQL, builds, runs the local tests and removes the [Docker proxy](../../../infra/nginx/compose.yaml) at the end. The [nginx configuration](../../../infra/nginx/nginx.conf) allows caching only on the control. The development PostgreSQL stays active. The isolated database is removed in the cleanup block of the rehearsal.

Repeating the CDN test requires authorization and an active tunnel used only for tests, with [these routes](../../../infra/cloudflare/m10.yml). Do not point a production domain at it. Run it separately, with no other suite using the merchant port.

```sh
pnpm test:m10 cloudflare
```

In this run the local DNS kept an NXDOMAIN. Only dev-app.tollguard.dev was resolved with 1.1.1.1 inside the test process, keeping HTTPS and certificate validation. The run used the observed behavior of the zone, without installing custom cache rules. At the end, the management DNS query confirmed zero records for the name, and cloudflared confirmed that the temporary tunnel was deleted. The certificate and the local tunnel credentials were deleted.

The logs record states and sizes without signatures, tokens or bodies. A failed run does not replace the last approved output of the group. Check the date before attaching the evidence to a release.

## Independence and migration

The [complementary run](independence.log) includes 13 tests, with cases shared with the earlier suites. Do not add up the counts as unique cases. A clean copy of the code without Git metadata was installed with `pnpm install --offline --ignore-scripts --frozen-lockfile`, using dependencies available in the local cache, and built with `pnpm build`. The test PostgreSQL was reused and temporary databases were generated for the destinations. The base field is null because there is no Git. The digests identify the files that were checked. See [procedure and limits](../../../docs/M10-independencia.md).
