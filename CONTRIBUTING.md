# Contributing to Tollguard

Use a working branch and a PR with its scope, risks, verification steps and regression tests. You submit your own contributions under Apache-2.0. Declare third-party code and preserve its notices. Do not include secrets, real wallets, databases or copies of traffic. For vulnerabilities, see [SECURITY.md](SECURITY.md).

Install with Node 24, pnpm 10.14.0 and the lockfile. Use Clarinet 4.3.0, Docker and OpenSSL. Run the [M11](docs/M11-release.md) checks. If the public interface changes, run `pnpm changeset add` and describe the impact on buyers and merchants. The release owner runs `pnpm changeset version` once and reviews versions, lockfile and changelogs before packing. Avoid independent version changes inside the fixed group.
