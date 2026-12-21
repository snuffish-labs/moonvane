# 0036. CI measures test coverage and fails under a floor per suite

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

A coverage sweep on 2026-12-21 (#771) found the tests reach about 82 % of Klådler's lines and 76–97 % of each
package's. Most of the gaps sat in the session path: the mounted session view, SessionHub's control messages, the `!`
runner. Nothing in CI measured coverage, so a change that dropped it went unnoticed. Snuffish asked for it to be
measured.

## Decision

- **`@vitest/coverage-v8` as a dev dependency.** It is Vitest's own provider and reads the coverage V8 already keeps,
  so the tests run as they are, with no instrumentation step. It adds 11 packages to the dev install and nothing to
  what ships. Its range follows `vitest`'s, since the two must be the same version.
- **A floor per suite, not one number.** Klådler, `@kladler/dsl`, `@kladler/core` and `@kladler/azure-devops` each set
  their floors for lines, statements, functions and branches in their vitest config. The first floors sit about a
  point under what each suite reached on 2026-12-21, so noise doesn't fail a build but a real drop does.
- **Only CI turns it on.** CI runs each suite with `--coverage`; `npm test` and `npm run check` run without it and
  stay as fast as they were.
- **Raise the floors by hand.** A PR that closes a gap may raise its suite's floor. Nothing raises them on its own, so
  a floor never moves in a PR that didn't mean to move it.
- **Unit suites only.** Smoke and visual tests aren't measured, so `src/main.ts`, `src/renderer/main.tsx` and the
  gallery count as 0 %. The `.cts` preloads are left out: V8's remapper can't parse them.

## Consequences

- A PR that deletes tests or adds untested code fails CI when its suite falls under a floor. The fix is a test, or,
  when the code really can't be unit-tested, a lower floor that the PR says why it needs.
- `@kladler/core`'s own suite reaches less of it (76 % of lines) than all suites together, since Klådler's tests run
  core from source too. Its floor is about its own tests.
- Coverage says which lines ran, not that a test checked them. It points at gaps; review still decides whether a test
  means anything.
