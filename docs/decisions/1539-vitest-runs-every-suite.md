# 1539. Vitest runs every suite, and Playwright drives the browser

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

CI's visual checks took about 11 of its 16 minutes, and every pull request waits for them twice: once on its own and
once in the merge queue. Snuffish asked whether Playwright should replace Vitest.

Both are here already. Vitest runs every suite, and the visual and smoke tests drive Chromium and Electron with
`playwright-core`. The question is which one runs the tests.

| Way | What it gives | What it costs |
| --- | --- | --- |
| Playwright Test for everything | One runner | The unit tests need no browser. Their mocks, fake timers, jsdom setup and coverage floors ([0036](0036-test-coverage-floors.md)) would be written again. |
| Playwright Test for the visual and smoke tests | Traces of a failed test, and jobs split by test instead of by file | A second runner with its own config, assertions and reports, for 33 files. The machine was already busy, so the runner alone saves little. |
| Vitest for all, over more machines | The time, with the tests as they are | Vitest splits by file, so one long file can hold a job back. |

## Decision

- **Vitest stays the runner for every suite.** `@playwright/test` isn't added.
- **Four CI jobs share the visual tests**, split with Vitest's `--shard`. `check` needs all four.
- **Board comparisons run side by side in their file.** `compare.visual.test.ts` and `compare-devops.visual.test.ts` use
  `it.concurrent`, since each board has a page of its own. Tests that watch focus, scrolling or time stay one by one.
  Two boards run at once: with Vitest's five, a review test beside them that allows 1.5 s took 1.8 s in CI.

## Consequences

- Each of the four jobs installs and builds again, which takes well under a minute.
- A test marked `it.concurrent` can't share a page or a variable with the others in its file.
- What would reopen this: failures in CI that a screenshot and the log can't explain but a trace would, or a file that
  holds its job back and can't be split or run side by side.
