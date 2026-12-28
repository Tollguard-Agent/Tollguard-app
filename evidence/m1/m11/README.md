# M11 · Local verification

Candidate 0.1.0 of December 20, 2026. Working base f368817 with local M11 changes. It does not match a published tag.

| Check | Result |
| --- | --- |
| Node 24.22.1 and pnpm 10.14.0 | 51 unit tests and 59 integration tests passed, none skipped |
| Clarinet 4.3.0 | 125 Simnet checks, and the Clarity and TypeScript vectors match |
| Distribution | Two consecutive packs with the same manifest. npm install in a temporary directory with scripts disabled, strict TypeScript and HTTP 402 responses in both adapters |
| Dashboard | Chromium at 390 and 1230 pixels, mode filter, JSON download and offline demo. Authenticated SDK query against both middlewares in the operator change rehearsal |
| Local image | API, worker and signer import with the network disabled, Node 24.24.0 and UID 1000 |
| Inventory | 91 versions of direct and transitive npm packages, with no classifications pending from the generator |

[Test results](checks.log) · [Files and SHA-256](manifest.json) · [Reproduction and open items](../../../docs/M11-release.md)

The public history uses four earlier payments. No new transfers were made. The digests describe local tarballs. They do not prove identity in the registry. Public network checks, remote CI and the M12 delivery are recorded separately.

## CI candidate · December 24, 2026

Commit [f856c8c](https://github.com/Tollguard-Agent/Tollguard-app/commit/f856c8c16471bf2067ce9f18e17f9144089a2385) of main, with the packages at 0.1.3.

| Check | Result |
| --- | --- |
| [M1](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/51688667544) | 136 unit tests and 60 integration tests passed. The Windows permissions test is skipped on Linux and passed in the windows-journal job |
| [M1 candidate](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/51689437978) | Manual run from main. Same unit tests, and the distribution validated. The 15 digests in SHA256SUMS match the artifact |
| Docker image | Build of infra/Dockerfile and import of API, worker and signer with the network disabled |
| Packages | The four tarballs in the artifact are byte for byte identical to the ones published on npm |

[Docker output](docker.log) of the second run, without the color codes. `docker run` prints nothing when the imports finish well. The last line opens the next step of the job. The artifact expires on March 24, 2027.
