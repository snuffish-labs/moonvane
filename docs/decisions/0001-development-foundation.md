# 0001. The development foundation: rules, checks and the life cycle of a change

- **Status:** Approved
- **Date:** 2026-12-15

## Context

Klådler is built mostly by Claude agents, one plan step per PR. Without guard rails that tends to produce code that
works on the happy path but carries unused options, silent fallbacks, untested branches and drift from the design.
The foundation below was agreed with Snuffish before plan step 1.

## Decision

- **Rules in `AGENTS.md`** (loaded by `CLAUDE.md`), with the life cycle and definition of done in
  `docs/development.md` and a PR template that repeats it.
- **Stricter TypeScript** on top of `strict`: `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noUnusedLocals`, `noUnusedParameters`, `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`,
  `verbatimModuleSyntax`. `noPropertyAccessFromIndexSignature` was left out: it only turns `process.env.X` into
  `process.env["X"]`.
- **Biome for lint and format, not ESLint and Prettier.** `typescript-eslint` 8 supports TypeScript below 6.1, and
  this repo is on TypeScript 7. Biome needs no TypeScript API, runs in milliseconds and covers both jobs. Its
  `noFloatingPromises` and `noMisusedPromises` rules give the type-aware checks that matter most here.
- **Knip** fails CI on unused files, exports and dependencies, which is where speculative code shows up first.
- **No coverage threshold.** A percentage invites tests written to hit lines. The rule is a test that fails without
  the change, checked in review.
- **PR size gate** at 1000 changed lines, with a `Large PR:` escape hatch that has to say why.
- **`main` is protected:** the `check` job must pass, no force-pushes, squash-merge only, merged branches deleted. The default branch was renamed from `master` to `main` the same day.
  No required approving review, since Snuffish merges their own agents' PRs and GitHub doesn't let an author approve.
- **Dependabot** weekly, grouped.
- **Visual and accessibility gates** come with the UI: the contrast test in plan step 1, screenshots and axe in step 2.

## Consequences

Every existing file was reformatted once by Biome (2-space indent, 120 columns, matching the code as it was). Agents
run `npm run check` before pushing. Changing any of the above needs a new record that supersedes this one.
