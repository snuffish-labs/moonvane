# 2836. Twelve visual jobs, and the unit tests dealt by time

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [2787. Every CI job takes about three minutes](2787-ci-jobs-of-three-minutes.md)

## Context

GitHub Team gives the repository 60 machines at once instead of 20, so jobs hardly wait for one any more, and a run is as
long as its longest chain of jobs. In a pull request, that was some 20 seconds of looking at which files changed, then the
slowest visual job or the unit tests with *Coverage* after them: about 309 seconds in all (the median of nine runs on
2026-12-31). A machine can be 1.4 times as slow as another, and with this many jobs one of them always gets a slow one. So
the way to a shorter run is less work in each job, not only the same work in each.

## Decision

- **The visual tests run in twelve jobs.** The files longer than a job's share are split: the longest groups of
  demonstrations have a file for the Mac and one for Linux, and the boards of the work items, the gallery's command menus
  and the review of one long file have files of their own.
- **The unit tests run in five jobs, dealt by time** as the visual ones are (`vitest.by-time.ts`). Vitest dealt them by a hash
  of their paths, so that one job had more than twice as much to do as another. `tests/seconds.json` lists only the files
  of a few seconds or more.
- **The smoke tests that don't measure the app have a job of their own.** *MoonVane* keeps the one that does, and its
  budgets.
- **The first job asks GitHub's API which files changed** instead of fetching the whole history. The API names 300 files at
  most, so a larger pull request runs everything, as does one the API gives no answer for.

Left out: more jobs than this. Each spends about 35 seconds on installing and building, and the unit tests can't be shorter
than `app.test.tsx`, which takes a minute and a half alone.

## Consequences

- The first run took 213 seconds. How much of that lasts shows in the median of many runs, which goes in
  [#2618](https://github.com/snuffish-labs/moonvane/issues/2618).
- A run has 21 jobs that check something, where it had 15, for some four machine-minutes more. If runs start to wait for
  machines again, fewer jobs is the first thing to try.
