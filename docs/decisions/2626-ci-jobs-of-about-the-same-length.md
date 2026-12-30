# 2626. CI's jobs take about the same time, and the unit tests run in two

- **Status:** Accepted
- **Date:** 2026-12-30
- **Supersedes:** [2312. The app launch and the unit tests share a CI job again](2312-one-job-for-the-app-and-its-tests.md)
- **Amends:** [1539. Vitest runs every suite, and Playwright drives the browser](1539-vitest-runs-every-suite.md)

## Context

Snuffish asked for CI runs that take 50 to 75 % less time ([#2618](https://github.com/snuffish-labs/moonvane/issues/2618)).
[2619](2619-main-is-checked-in-the-merge-queue.md) took a third of the machine time away, so runs wait less for a machine.
What was left was a run of about 12 minutes: *MoonVane* took 10 to 13, more than half of it unit tests, and the four visual
jobs 7 to 11, since Vitest deals files out by their paths.

[2312](2312-one-job-for-the-app-and-its-tests.md) put the unit tests back beside the app launch, because the slowest visual
job was as long as both together, and one more job was one more to wait for. It named what would reopen it: a visual job
that is no longer the slowest.

## Decision

- **The unit tests are two jobs of their own.** A *Coverage* job puts their two reports together and holds them to the
  floors ([0036](0036-test-coverage-floors.md)). *MoonVane* keeps types, lint, the packages' suites, the build, the app
  launch and the budgets.
- **Five visual jobs, dealt by time.** `tests/visual/seconds.json` lists how long each file took in CI, and
  `tests/visual/deal.ts` gives the longest file left to the job with the least to do. A list that is out of date makes the
  jobs uneven and nothing else: every file still goes to one job.
- **A run that the merge queue dropped stops at once.** The queue starts a new run when something ahead changes, and the
  old one's jobs went on: on 2026-12-30, 45 runs tested 26 pull requests. Cancelling them would need a permission to write
  to Actions, so each job looks whether its branch is still there instead.

Tried and left out:

- Playwright's headless shell instead of Chrome: 17 % less processor time, but it draws words wider and styles lines that
  `content-visibility` holds back, so the tests of both fail in it.
- One browser context for all pages of a file: about 14 % less, but its pages would share `localStorage`.
- More test files at once in the visual jobs: no gain, since the processors are busy.
- Unit tests on all four of a machine's processors instead of the three Vitest takes: 13 % faster on another machine, but
  in CI each test then took up to twice as long, and one ran past its 5 seconds.
- Vitest's threads for the unit tests: two tests fail.

## Consequences

- A run uses four more machines, and each installs and builds again, about 40 seconds. If runs start to wait long for a
  machine again, fewer jobs is the first thing to try.
