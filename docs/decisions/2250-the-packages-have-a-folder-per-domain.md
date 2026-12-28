# 2250. The packages have a folder per domain, as `src/main` has

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

[Decision 0056](0056-src-by-process.md) gave `src/main` a folder per domain. The packages grew without one:
`packages/azure-devops` had 45 files in one folder, `packages/github` 29 and `packages/pulls` 24, and `packages/core` had
45 beside its `session/` and `surfaces/`. Snuffish picked the layout below from three on 2026-12-28. The other two:

- **Only `core`** moves a third as many files, but leaves the packages with two rules.
- **By what the code does** (`reads/`, `sends/`, `claude/`, `kept/`) shows at once which files can write to Azure DevOps
  or GitHub. It spreads one subject over several folders, and 24 of the 45 files in `azure-devops` would be in `reads/`.

## Decision

- **A folder per domain in a package's `src/`**, and the same folders in its `tests/`. `azure-devops` and `github` use the
  same name where they do the same thing: `account`, `api`, `pulls` and `waits`.
- **At the top** stay the package's entry points, its main class, the files that run as processes of their own, and what
  several domains share. `session-host.ts` is still in `session/`.
- **`packages/dsl` stays flat.** Its 16 files are the parts of one language.
- **What a package exports keeps its name.** `@moonvane/core/diff` is `src/review/diff.ts`: the path is in `package.json`
  only.
- **Files keep their names**, as in decision 0056, so open branches can merge over the move.

## Consequences

- A branch from before this adds its new files at the top of `src/` or `tests/`. They go in a folder when it merges `main`.
- Some paths repeat themselves, such as `pulls/pulls.ts`.
- Older decision records name the old paths. They say what was true then, so they stay.
