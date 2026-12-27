# Private testnet Workers

From the root, build with `pnpm build` and test with
`node --test tests/cloudflare-private.test.mjs`.
With Wrangler 4, run `wrangler deploy --dry-run -c apps/worker/cloudflare/observer.jsonc`
and repeat for `sponsor.jsonc`. The Cloudflare deployment is done separately from the Amplify one.

Both services have no HTTP entry, preview URL or cron. Before
enabling events, implement and validate the private RPC service bindings.

* The observer processes one purchase per event. OBSERVATIONS provides
  due, read and save with the revisions and dates of the PostgreSQL store.
* The processor only reconciles an earlier attempt. JOBS provides nextRecovery,
  claim, update and retry. nextRecovery must filter by operator, sponsor and mode
  and pick only jobs pending reconciliation. AUTHORITY provides
  lookup and reconcile. The deployment must set OPERATOR_ID, MODE and SPONSOR
  and inject VAULT_KEY as a secret. It does not allow signing or broadcasting.

Do not use the Amplify administrative token in the Workers. Test the isolation
per merchant, lease expiry and retries before scheduling the events.
