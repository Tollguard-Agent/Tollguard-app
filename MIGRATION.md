# From StacksAgent to Tollguard

Tollguard was built from scratch in `Tollguard-Agent/Tollguard-app`. The SDK, the API and the Clarity contracts import no code from the earlier prototype.

## Previous repository

The prototype and its history stay in the [previous repository](https://github.com/zzzbedream/stacksagent-pay/tree/f62caede21884a8eb3211b6b21ca591f64b586ef). It has been archived as read-only since December 30, 2026. Its README and its description link to this repository. Row 1 of the [M1 matrix](docs/M1.md) records it.

## Brand and packages

- The packages have used the `@tollguard-stacks` scope since the first version, and their metadata points to this repository.
- `pnpm check:brand` runs locally and in CI. It reviews the text files in the repository, including new untracked ones. This document is the only one that may mention the previous name.

[GitHub guide to archiving repositories](https://docs.github.com/en/repositories/archiving-a-github-repository/archiving-repositories)
