# From StacksAgent to Tollguard

Tollguard is built from scratch in `Tollguard-Agent/Tollguard-app`. The team will define the first version of the SDK, the API and the Clarity contracts without importing earlier code. Development can move forward while the M1 redirect is being resolved.

## Contractual redirect · Lucas

1. The [historical repository](https://github.com/zzzbedream/stacksagent-pay/tree/f62caede21884a8eb3211b6b21ca591f64b586ef) is already identified. Treat `zzzbedream/stacksagent-pay` as the main candidate for the redirect to `zzzbedream/tollguard`. Confirm with Lucas before taking the destination.
2. If the historical path is confirmed, rename that repository on GitHub, preserve its history and prepare a PR that brings in the new tree without carrying over dependencies from the old one. Review leftover files, integrations and permissions before publishing. Keep the working repository separate until the move is agreed.
3. Check the agreed URL with `curl -IL` and confirm that `git ls-remote` resolves the same SHA on both paths. Attach the results to the release. Keep the previous name free.

## Brand and distribution · Cristian

- Use Tollguard and the `@tollguard-stacks` scope from the first version. Update origin, links and integrations when Lucas confirms the destination.
- Run `pnpm check:brand` locally and in CI. The check reviews the text files in the repository, including new untracked ones. This document is the only exception.
- Verify the tarballs, the npm metadata, the published documentation and the dashboard separately.

[GitHub guide to renaming repositories](https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository)
