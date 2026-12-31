# 2881. `npm run check` runs its parts side by side

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

Every agent runs `npm run check` before a push. It ran its parts one after another: typecheck, lint, MoonVane's tests, then
the typecheck and tests of each package. In a cloud session with four cores that took 9 minutes and 45 seconds, and 9:25
of it was tests. Three things made them slow:

- Vitest leaves one core free, and each of the five packages' suites waited for the one before it.
- A test's git read the settings in your home folder. In a cloud session those sign every commit, which took 80 ms
  instead of 5.
- In Claude Code's shell, `git` is a wrapper that reads a repository without running its programs. It makes each read slower.

## Decision

- **Typecheck and lint run at the same time** (`scripts/at-once.sh`). The tests start only when all of them pass, so a type
  error still shows within seconds.
- **All tests run in one go** (`vitest.check.config.ts`), with a worker per core and the longest files first.
  `tests/seconds.json` lists the packages' long files too.
- **The tests' git reads none of your own settings** (`vitest.git.ts`), so they do the same on every computer.

CI keeps its own jobs and Vitest's own number of workers: with one per core, tests there ran past their five seconds.

Left out:

- Running only the tests a change reaches (`vitest --changed`). Many tests read files they don't import, such as docs and
  styles, so a failure would first show in CI.
- Sharing a worker between files (`isolate: false`). Vitest reckons it saves about 34 seconds, but one file's leftovers
  could then break another.

## Consequences

- On the same four cores the check takes 5 minutes and 50 seconds (one run). What is left of that is processor time.
- What typecheck and lint print shows only once they have all ended.
- The check uses the whole computer, so two at once on one machine take about twice as long.
