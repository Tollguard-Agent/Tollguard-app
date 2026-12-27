# Local PostgreSQL for Tollguard

From the monorepo root, with Node 24, pnpm and Docker Compose running, run `pnpm db:up` and `pnpm build`. The development instance is limited to `127.0.0.1:55432`. The container uses PostgreSQL 17, the `tollguard_test` database and the persistent volume `tollguard-local_postgres-data`. It does not reuse servers listening on 5432.

| Command | Effect |
|---|---|
| `pnpm db:up` | Creates random local credentials in .secrets, starts PostgreSQL and applies new migrations under a lock. It rejects changes to applied migrations. |
| `pnpm db:psql` | Opens an administrative console inside the container, for development only. Use `\dt` to list tables and `\q` to quit. |
| `pnpm test:db` | Prepares the environment, builds, creates two HTTP replicas and tests the real database. It removes the rows of the test's random operator at the end. |
| `pnpm start` | Starts the facilitator on loopback after verifying access to PostgreSQL. No merchant credentials are preloaded. |
| `pnpm db:stop` | Stops the service and keeps the volume and the credentials. |

Keep the .secrets folder next to the volume. Do not upload it, copy it to the dashboard or delete it when restarting. The application role `tollguard_app` uses .secrets/pg-app. The administration role is reserved for migrations and test preparation. Use a trusted local Docker context.

## Facilitator boundary

The internal API receives a server Bearer credential of 32 bytes in hexadecimal. The tests generate the credentials in memory and store only their SHA-256 digest in PostgreSQL. The buyer SDK still needs no API key. The Standard and [Strict](../../docs/strict-http.md) policies are configured beforehand. For Strict, use the signed route /buyer/offers. The routes use the prefix `/internal/v1/{operatorId}/{merchantId}`.

- `POST /buyer/offers` is the route used by [Express and Hono](../../docs/standard-http.md). It receives url and resource with the quote proof in the headers. Issuance verifies the signature and the identity and commits the nonce in `quote_nonces` before querying the chain. See [M09.1](../../docs/M09.1.md) for migration 007 and the service configuration. The API rebuilds requestHash and deliveryHash.
- `POST /buyer/payments/{payId}` receives url, resourceHash and waitMs together with the pay proof. After admitting and releasing the transaction, it waits for confirmation up to the given limit. It returns 202 or a private delivery reservation. The merchant consumes the reservation on the server and returns only the receipt and the resource. Resume through the [M05 delivery route](../../apps/worker/README.md).
- `POST /offers` requires JSON with purchaseId, resource, requestHash, payer and deliveryHash. The merchant backend must verify the buyer's proof and rebuild the request before calling. Price, recipient, sponsor and depth come from the stored policy. Changing the terms of a reference produces 409. An expired offer returns 410.
- `GET /payments/{payId}` returns the validity of the offer and the initial states. Permissions are checked on every request. A credential that was revoked or belongs to another merchant receives 404. The [M05 projection](../../apps/worker/README.md) exposes settlement, validity and delivery.

- `GET /buyer/payments/{payId}` requires the backend credential and the fields signed by the buyer for the public GET `/v1/payments/{payId}`. The merchant adapter must forward the fields without changing them. Register the canonical HTTPS origin in public_origin of the policy version before issuing. If it is missing, the buyer's query fails safely. The status_nonces table keeps consumed proofs across replicas. Operational cleanup may only remove rows whose retain_until has passed.

For a runnable integration, see [the test with two replicas](test/storage.test.mjs). Each transaction limits the merchant context to the current connection. The [row-level policies](https://www.postgresql.org/docs/17/ddl-rowsecurity.html) protect against unfiltered queries with the application role. The server that sets the context and its credentials are part of the trust perimeter.

Issuance persists the terms and the event in the same transaction. The reservation generation prevents a late worker from closing a reassigned event. These events are for issuance only. Retrying uncertain signatures, transfers or deliveries requires reconciliation. [Sponsorship admission](../sponsorship/README.md) uses sponsor_attempts, an economic queue independent of offer_events. Only the worker has transition permissions. The single reservation in deliveries references the payment_history revision that authorized it.

## Future deployment

[Amplify Gen 3](https://docs.aws.amazon.com/amplify/latest/userguide/backend-database.html) offers managed PostgreSQL. Its [direct connection](https://docs.aws.amazon.com/amplify/latest/userguide/security_iam_backend.html) bypasses the row-level policies, and [role administration differs](https://docs.aws.amazon.com/amplify/latest/userguide/backend-postgres.html). Before choosing where to host the facilitator, repeat the isolation tests with the service's real identity. The Docker startup script is for local use only.
