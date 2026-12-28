# Tollguard security

M1 is an experimental candidate for Stacks testnet. Do not use production keys, assets or services. Fixes are prepared on the main branch.

## Private report

Open the repository's **Security** tab and choose [Report a vulnerability](https://github.com/Tollguard-Agent/Tollguard-app/security/advisories/new). Only the maintainers can read the report. Do not open a public issue with the reproduction. If the option does not appear, ask the maintainers for a private channel before you send technical details.

State the version or commit, the component, the impact, the minimal steps with synthetic data, and the expected and observed results. Leave out keys, SQLite files, tokens, signatures, certificates, cookies, attachments with secrets and full HTTP traces. Replace private identifiers with made-up values.

## Operator response

- If a credential is exposed, revoke it and rotate it. Contain the route and keep only sanitized evidence. Do not reuse a compromised wallet.
- If it is unclear whether a transaction was broadcast, reconcile the txId and nonce of the original attempt. Do not resend, and do not grant another execution of an uncertain resource.
- If a cache returns protected content, suspend the route, purge the affected cache and repeat the tests with a second client before reopening.
- Coordinate the fix, review the affected versions and publish an advisory when it is safe.

[Controls and risks](docs/architecture/04-security.md) · [Restoration](docs/M10-independencia.md)
