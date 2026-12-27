# Proposed infrastructure for M1

The [M10 rehearsal](../evidence/m1/m10/README.md) used a temporary Cloudflare tunnel that has since been retired. Keep the public site separate from the API test traffic.

| Component | Scope | Check |
|---|---|---|
| GitHub | PRs, CI without signing secrets, artifacts by SHA and a tagged release | Run M1 on the integration branch and link the run |
| AWS Amplify Gen 3 | Preview of the dashboard and documentation in the `tollguard-dev` project, selected region `us-east-2` | Check availability and plan before creating resources. Promote only after validating the preview |
| Cloudflare | Lucas enables the domain and the test subdomain. Apply a cache bypass on payment, status and protected resource routes | Keep the exported rules, the headers and the origin counter |
| nginx + Docker | Local proxy in front of Express and Hono, with caching enabled on a control route | Store the compose file, configuration, versions, requests, states and logs |

## Validation matrix

1. Test the same resource through the direct origin, nginx and Cloudflare, on both Express and Hono. A public control route must produce a HIT to verify that the cache works.
2. Request without payment (402), with a valid payment (200), with the same proof (409) and from another client without credentials (402). Check that errors contain no paid content and that the origin made a single delivery.
3. Record `Cache-Control`, `Vary`, `Age`, `CF-Cache-Status`, the request identifier and the delivery counter. Do not rely on Vary alone. Fail if there is a HIT on a protected route. Hide signatures and tokens.
4. Repeat in parallel from two instances and after restarting the service. Inject a node timeout, a disconnection after the broadcast, a storage outage and a sponsor failure. When in doubt, query the txId before sending again. Never deliver without verification.
5. Store results by adapter, proxy, scenario, date and SHA. Record the cleanup of test resources.
