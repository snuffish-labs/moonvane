# 0027. Azure DevOps's main-side code is one class in its package; core takes the JSON-file and git-diff helpers

- **Status:** Accepted
- **Date:** 2026-12-17

## Context

About 550 lines of `src/main.ts` hold the PR inbox's state and orchestration: the inbox, the last sync, the
signed-in user, the next-step and push-read caches, new comments, and the `PULLS_*` and `devops:*` handlers. No test
reaches them, and most of `main.ts`'s recent churn came from there. [Decision 0007](0007-features-are-packages.md)
already says one Azure DevOps package serves the PR inbox and the DevOps area. An architecture review and a grilling
on 2026-12-17 settled how that code moves into `packages/azure-devops`, in six steps (tracking issue
[#565](https://github.com/snuffish/kladler/issues/565)).

Three things stood in the way:

- The inbox code reads and writes the profile's JSON files with `src/json-file.ts`, and diffs a pull request with
  `src/diff.ts`. A feature imports only core's public exports (0007, point 1), so it can't reach either. 0007 also
  makes the review core's (point 4), and `diff.ts` is the review's git code.
- The architecture page said main runs the git calls, not core, "since the packaged main has only `dist` and no
  `node_modules`". That reason no longer holds. Main already imports values from `@kladler/core`, and the package
  built on 2026-12-16 shipped without it: its main gives `MODULE_NOT_FOUND` for `@kladler/core`, because both
  workspace packages were root `devDependencies`, which electron-builder leaves out. The Package workflow never
  loaded the packaged main, so CI missed it.
- Plan M3's R3 is ticked "app-area contract written", and 0007 (point 2) says that contract is written in M3 slice 1
  for the PR inbox. It was never built: nothing in the code is such a contract.

## Decision

- **Core takes the helpers.** `json-file.ts` and `diff.ts` move into `packages/core/src` as public exports of
  `@kladler/core`, with their tests. The git calls still run in the main process; only the module that holds them
  moves. The window imports only `diff.ts`'s types. The JSON-file helpers are a subpath of their own,
  `@kladler/core/json-file`, because the window imports values from main's settings and key map modules, which read
  JSON files; through core's index they pulled all of core, the Agent SDK included, into the window's bundle.
- **The packaged app gets both workspace packages.** `@kladler/core` and `@kladler/azure-devops` are root
  `dependencies`, so electron-builder packs them into `app.asar/node_modules`. Core lists `@tanstack/ai-sandbox`, a
  peer of `@tanstack/ai-claude-code` that npm installs but electron-builder doesn't pack. The Agent SDK's own Claude
  Code binary stays out of `app.asar`: main runs the user's `claude`, and vc ships its own copy. A Package workflow
  step loads both packages with the packaged app's own Node, from a copy of the app outside the checkout.
- **A feature's main-side code is one class in its package.** For Azure DevOps it is `AzureDevOps`, exported from
  `@kladler/azure-devops`; main holds one. Main passes in everything that needs Electron (the profile folder, a
  sign-in store over `safeStorage`, the forks of the sync and of Claude's read-only hosts, `fetch`, the settings and
  the log), and nothing from Electron crosses into the package. Main keeps parsing what a page sends at the edge, and
  the Dock, badge, tray, alerts and messages to the window, as reactions to the class's changes.
- **No general app-area contract.** The `AzureDevOps` class's interface is the PR inbox's main-side contract. A
  general one waits for its second caller, the DevOps area, as 0007 point 2 asks. This record replaces 0007's "written
  in M3 slice 1" for that contract.

## Consequences

- AD2 to AD6 move the inbox's files, state and handlers into the class, one step each; until they are done, the
  inbox's state stays in `src/main.ts`.
- The packaged app is larger by core's production dependencies in `app.asar`.
- A package that ships without a workspace package main imports now fails the Package workflow, on every push to
  `main` and on a pull request that touches the packaging or either package's `package.json`.
