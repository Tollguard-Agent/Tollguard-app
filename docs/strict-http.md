# M08 · Strict payments with Model A

The [HTTP integration](standard-http.md) keeps the same GET routes, purchase proofs and single delivery reservation. In Strict, the issuer signs Q and the payer authorizes the call to Settlement. The buyer does not need an API key. Standard is still the default mode.

## Trusted configuration

Use a merchant policy, a sponsor and a trusted deployment that were verified beforehand. A writer record contains exactly five fields. The example below uses values from the integrator's configuration.

```ts
const writer = {
  contract: config.settlementPrincipal,
  version: 1,
  guard: config.guardPrincipal,
  generation: 1,
  issuerKeyId: config.issuerKeyId,
}
```

- The principal identifies the full Stacks contract. Check the sources, network, domain and generation before authorizing it. The issuer identifier is SHA-256 of the bytes of its compressed public key, in hexadecimal. Keep the private issuing key separate from the wallets and out of the repository.
- Apply `pnpm db:up`. [Migration 006](../packages/storage/migrations/006_strict.sql) keeps Standard with a null `strict_deployment`. For Strict, manage the writer object in the corresponding row of `resource_policies.strict_deployment`. Do not include expiryHeight. The policy keeps the price, recipient, sponsor and public origin. The internal API takes the destination from PostgreSQL.
- The API uses `TOLLGUARD_TESTNET_NODE` and `TOLLGUARD_ISSUER_CONFIG`. The latter points to a private JSON with a list of entries `{operatorId, keyFile, writers: [writer]}`. The reference issuer reads the Stacks private key file in hexadecimal and only signs typed offers for those writers and that operator. It runs inside the local API. The Issuer interface accepts another implementation. Keep the file permissions limited to the service.
- The [sponsor signer](../packages/sponsorship/README.md) needs its own `policy.writers` list with the same fields. A missing list rejects Strict. Keep the M04 policies for merchants, budgets and routes. Also configure the read node of the observer. Running local tests does not require enabling broadcast.

## Integration

Use protect and paymentStatus from `@tollguard-stacks/express` or `@tollguard-stacks/hono` with the [M06](standard-http.md) backend.

```ts
app.get('/daily', protect({
  ...backend, mode: 'strict', path: '/daily', resource: 'daily',
  version: 1, amountSats: 125n, waitMs: 1500,
}, async () => Response.json(await dailyReport())))
app.get('/v1/payments/:payId', paymentStatus(backend))
```

In the [buyer SDK](../packages/sdk/README.md), set the trusted policy before requesting the offer. The resource version is independent of the writer version.

```ts
const client = createTollguardClient({
  ...buyerConfig,
  resources: {
    '/daily': {
      resource: 'daily', version: 1, mode: 'strict', depth: 2,
      payee: config.payee, sponsors: { byos: config.sponsor },
      settlement: writer, currentHeight: () => chain.canonicalHeight(),
    },
  },
})
const result = await client.get('/daily', { operationId: job.id, maxSats: 125n })
```

For Managed, use the managed entry with the approved principal. Keep the operationId and the local store to resume a 202. The buyer rejects a status query whose guard, contract, version, generation, issuer or expiry differs from the purchase.

## Security and rotation

1. The issuer verifies the temporary proof and queries G1 at the tip and at the previous block. Both must authorize the writer. It requires the correct domain, an active guard and a free K. It sets E to the observed height plus 24. The offer and its signature are saved together before the 402 is returned.
2. The API and the signer rebuild the call, the signatures and the postconditions. The minimum margin is four blocks. The worker queries G1 again before broadcasting. If there is uncertainty after signing, it keeps the attempt in review for reconciliation.
3. The observer checks the signed bytes, the successful result and the guard's print event with the exact K, Q, writer, generation and height. It must come before the sBTC transfer authorized in that transaction. It uses the inclusion height to compare with E. It keeps the [M05](../apps/worker/README.md) checks for ancestry, freshness and reorganization.
4. To rotate, first enable the new writers in G1 and in the trusted lists. Change the issuance policy and update the buyer configuration for new purchases. Keep the previous sponsorship permissions while the old purchases drain. Existing purchases recover the original offer, even if the mode changes. A later retirement does not invalidate an earlier canonical inclusion. Follow the [rollback procedure](../contracts/README.md) to restore a version.

## Local verification

Run `pnpm test`, `pnpm test:db` and `pnpm contracts` with Node 24, Docker, OpenSSL and Clarinet 4.3.0. The [HTTP test](../apps/signer/test/sponsorship.test.mjs) uses real local signatures, PostgreSQL and mTLS. In the BYOS cases, the arguments extracted from the signed transactions run on [Simnet](../apps/signer/test/strict-simnet.mjs), and the event is rebuilt from the record read in G1. The test configures the domain and simulates the sponsor in a temporary copy, with a test token. Blocks, broadcast and indexer responses are simulated. The [next milestone](M1.md) requires reviewing the deployment and checking real sponsorship and events on testnet.
