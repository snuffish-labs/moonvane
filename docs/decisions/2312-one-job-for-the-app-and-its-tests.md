# 2312. The app launch and the unit tests share a CI job again

- **Status:** Superseded by [NNNN](NNNN-ci-jobs-of-about-the-same-length.md)
- **Date:** 2026-12-28

## Context

[2290](2290-unit-tests-beside-the-app-launch.md) gave CI's unit tests a job of their own, to stay only if whole runs got
shorter, waiting for machines included. Nine merge queue runs later they hadn't. Compared with 18 runs from the same day
that also started while 13 or more other jobs ran, the median run went from 853 to 1,075 seconds, and from 707 to 742
without its longest wait for a machine.

The slowest visual job takes about as long as the whole *MoonVane* job, so a shorter *MoonVane* job doesn't end a run
sooner. When several pull requests are in the queue, runs wait for machines, and the split asked for one more.

## Decision

*MoonVane* is one job again: types, lint, tests, build, app launch and budgets.

## Consequences

- A faster CI run comes from less work or fewer machines per run, not from more jobs, as long as runs wait for machines.
- The slowest visual job decides how long a run takes. Splitting *MoonVane* is worth another try only if that changes.
