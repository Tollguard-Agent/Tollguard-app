# Tollguard dashboard

From the repository root run `pnpm dashboard` and open [the local dashboard](http://127.0.0.1:4173). The ledger shows the four M09 test purchases with the confirmations observed at that time. Payments and contracts link to the testnet explorer. The filter changes the list; the totals always cover the whole pilot.

## Inspect an agent's purchase

Run `pnpm build:dashboard` and mount the dashboard in the trusted Node process that already holds the buyer client and its open journal. From the repository root:

```js
import { dashboard } from './apps/dashboard/server.mjs'

const operationId = job.id
const panel = dashboard(() => client.inspect(operationId))
panel.listen(4173, '127.0.0.1')
// Close it with panel.close() when the session ends.
```

In the browser select **INSPECT MY PURCHASE**. The agent fixes the local identifier. The browser receives only the status fields and can download them as JSON. The SDK signs the status GET on the merchant's configured origin. For a delivered purchase, the journal keeps the encrypted proof for seven days. An inspection error never authorizes paying again.

Use the dashboard only on a trusted personal machine. It checks Host and Origin and requires its own header. A local process can imitate those headers. Do not expose it through tunnels, public ports or shared computers. Do not attach private exports to public evidence.

## Static site

Publish only the contents of `apps/dashboard/dist`. The build keeps an explicit list of fields from the M09 JSON files. Do not copy the server, environment variables or journals to the site. The signed inspection works only with the local agent connected. The standalone file `.cache/tollguard-m1.html` shows the demo without a server.

### Private inspection messages

The page shows English text for every code and action of the buyer catalog that M14.10 added to `@tollguard-stacks/sdk` (Node 24): a message, a safe next step and the local code. The server response keeps the SDK text unchanged. A failed inspection does not mean a failed settlement. The dashboard tells reconciliation, inspection limits, incidents and a denial before broadcast apart, and shows the denial only when the status confirms it explicitly. It never authorizes or resumes a payment from the browser.
