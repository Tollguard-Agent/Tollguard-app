# Agent Pass

The demo.tollguard.dev Worker publishes the price at GET /agent-pass. The 125-sat resource is a test pass with a unique identifier. The client uses @tollguard-stacks/sdk/buyer over HTTPS, and only the server holds the merchant credential. The API binding carries the requests to the api.tollguard.dev Worker. The public URL and the resource are bound to the payment commitment.

The page and the HTTP 402 challenge stay accessible. Issuing offers and taking payments require an authorized window of the M09 pilot. The sponsor policy is limited to the test wallet. The agent and the operator use separate processes on the same machine.

## Configuration

With the monorepo built and the production identities prepared, apps/demo/setup.mjs registers the policy and creates the private file demo.json for Wrangler. From the root, deploy with `wrangler deploy --config apps/demo/wrangler.jsonc --secrets-file "$PWD/.secrets/edge-production/demo.json" --no-autoconfig`.

The agent uses .secrets/demo-buyer/policy.json with operatorId, merchantId, payer, payee, sponsor and the buyer's publicKey. It only needs the payer's key to authorize the origin. Its encrypted journal, the pass and the credentials stay out of Git. The operator uses the pay-id to process the order admitted by Amplify.

## Evidence

See evidence/m1/demo-agent-pass.json and its log. The first offer was denied before the sponsorship was signed, because of a fee change. The denial was verified in the journal and the database before the second offer. One transaction was broadcast. Keep the journals and the operation markers. If a response is uncertain, use recovery by pay-id and verify the status before any other action.
