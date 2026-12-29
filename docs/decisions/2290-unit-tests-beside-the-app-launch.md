# 2290. CI runs the unit tests beside the app launch

- **Status:** Superseded by [2312](2312-one-job-for-the-app-and-its-tests.md)
- **Date:** 2026-12-28

## Context

Snuffish asked for a faster CI run ([#2276](https://github.com/snuffish-labs/moonvane/issues/2276)). A run takes as long
as its slowest job. The *MoonVane* job took 516 seconds, the median of eight merge queue runs on 2026-12-28, and once
the slowest visual tests were quicker, it was among the ones the others waited for. About 108 of those seconds were the
smoke tests, which run one at a time because the launch times they measure would count another app's work.

No cut found in the job's tests was worth more than about 12 seconds without losing something they prove.

## Decision

- **Two jobs instead of one.** *MoonVane* builds and launches the app and holds the budgets. *Unit tests* has types, lint
  and every unit suite. `check` needs both.
- **The budgets stay with the app launch**, which measures most of them, so a run still keeps its numbers in one `perf`
  artifact.

## Consequences

- Each run takes one more machine, and installs and builds once more, which is well under a minute.
- When many runs start at once, that machine may have to wait. If whole runs, waiting included, don't get shorter, the
  two jobs become one again.
