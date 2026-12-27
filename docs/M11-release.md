# M11 · Testnet distribution

[Release v0.1.2](https://github.com/Tollguard-Agent/Tollguard-app/releases/tag/v0.1.2) matches commit `642cb9e55e766aa32e8be44357d968a4ba5aa6de`. The [CI on main](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/50728821197) and the [coordinated publication with a clean install](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/50729232774) passed. The M11 evidence for 0.1.0 is kept as background. Version 0.1.3 adds the M14.10 reconciliation and messages. See the [coordinated release](https://github.com/Tollguard-Agent/Tollguard-app/releases/tag/v0.1.3) to check its availability. The [integration guide](integracion.md) explains the roles of agent, merchant, operator and sponsor.

The [publication guide](npm-release.md) explains the rehearsals, the approval and the update process for the four packages.

## Distribution

| Package | Contents |
| --- | --- |
| [@tollguard-stacks/protocol](https://www.npmjs.com/package/@tollguard-stacks/protocol/v/0.1.3) | Terms, HTTP proofs and payment construction. Runtime dependency of the SDK. |
| [@tollguard-stacks/sdk](https://www.npmjs.com/package/@tollguard-stacks/sdk/v/0.1.3) | Buyer client, queries without delivery, x402 routes and HTTP backend. |
| [@tollguard-stacks/express](https://www.npmjs.com/package/@tollguard-stacks/express/v/0.1.3) | Adapter for Express 5. |
| [@tollguard-stacks/hono](https://www.npmjs.com/package/@tollguard-stacks/hono/v/0.1.3) | Adapter for Hono 4. |

Changesets keeps the four versions together. The rest of the monorepo stays private on npm. The development name of the repository stays in the metadata until the rename is verified. The owners approved [Apache-2.0](../LICENSE) for their own code, contracts and documentation. Each package keeps the full license text. External dependencies keep their own licenses and notices. The inventory in [Markdown](OSS.md) and [CSV](OSS.csv) is generated from the installed tree of the lockfile. The inventory of a base image, or of a consumer with other versions, may differ.

## Verify the public version

In a new directory with Node 24 and a package.json without dependencies, run

```sh
npm install --ignore-scripts @tollguard-stacks/protocol@0.1.3 @tollguard-stacks/sdk@0.1.3 @tollguard-stacks/express@0.1.3 @tollguard-stacks/hono@0.1.3 express@5 hono@4
node --input-type=module -e "for(const pkg of ['protocol','sdk','sdk/buyer','express','hono']) await import('@tollguard-stacks/'+pkg)"
```

## Reproduce the local rehearsal

Use Node 24, pnpm 10.14.0, Clarinet 4.3.0, OpenSSL and Docker. The test consumer is installed in a temporary folder outside the workspace. It needs access to the public registry or a compatible npm cache. Run it on a clean copy.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm check:brand
pnpm test
pnpm test:db
pnpm contracts
pnpm release:check
git diff --exit-code -- docs/OSS.md docs/OSS.csv
docker build -f infra/Dockerfile -t tollguard-candidate .
docker run --rm --network=none tollguard-candidate node --input-type=module -e "for(const role of ['api','worker','signer']) await import('./apps/'+role+'/dist/index.js')"
```

The distribution step generates the demo, regenerates the inventory, packs with pnpm and rejects unresolved internal dependencies, previous names, extra files or sensitive patterns. It checks declarations with strict TypeScript and NodeNext. It tests one real anonymous GET in Express and another in Hono, both with 402 and a private cache policy. The rehearsal does not broadcast payments. The [reference manifest](../evidence/m1/m11/manifest.json) lists files and digests. The newly built artifact stays in `.cache/release/<version>/`.

To test the tarballs from another folder with an empty npm project, set TG to the absolute path of the directory that holds the four files:

```sh
npm install --ignore-scripts "$TG"/*.tgz express@5 hono@4
```

The [image](../infra/Dockerfile) builds without network access after installing from the lockfile. It includes migrations and production dependencies. It starts the API by default. For the separate processes, choose the commands `node apps/worker/dist/main.js`, `node apps/worker/dist/observe-main.js` and `node apps/signer/dist/main.js`. Provision the secrets of each role outside the image. An isolated module import does not certify a production deployment.

## Checks for the contractual closing

- [ ] Verify the redirect of the previous repository, the canonical name and the links in packages and documentation.
- [x] Publish the four 0.1.3 versions and install them from the public registry. [Coordinated publication](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/50886526822), with a clean install.
- [ ] Review the diff, the licenses and the final notices, test the private report channel, and manually review logs, screenshots and video. Do not include wallets, certificates, signatures or stores.
- [x] Confirm [M1](../.github/workflows/m1.yml) on `main`: [run 51701085110](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/51701085110). The [December 24 purchase](../evidence/m14/README.md) repeats the public path with 0.1.3.
- [x] Run [M1 candidate](../.github/workflows/m1-candidate.yml) manually from main and verify SHA256SUMS: [run 51689437978](https://github.com/Tollguard-Agent/Tollguard-app/actions/runs/51689437978), with all 15 digests correct. Both workflows only have read access to the repository, with no publication permissions or signing credentials.
- [ ] Send the final video with the delivery notice.

The local evidence is in [M11](../evidence/m1/m11/README.md). The unchecked items close with the M1 delivery.
