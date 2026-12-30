# 2619. `main` is checked in the merge queue, not again after the merge

- **Status:** Accepted
- **Date:** 2026-12-30
- **Amends:** [0021. Performance budgets fail the build; trends only report](0021-performance-budgets.md)

## Context

Snuffish asked for CI runs that take 50 to 75 % less time ([#2618](https://github.com/snuffish-labs/moonvane/issues/2618)).
Most of a run was waiting: GitHub runs 20 jobs at once here, and with ten pull requests under way a run of 12 minutes took
20 to 50. Every change ran the whole workflow three times: on the pull request, in the merge queue, and on `main` once merged.

The queue's merge pushes to `main` the very commit it tested. Of the last 88 pushes to `main`, all 88 had a green queue run
on the same commit, and the 10 runs that failed on `main` said only that a test fails now and then.

## Decision

- **CI doesn't run on a push to `main`.** The merge queue's run is the check of what lands.
- **The performance trend runs in the merge queue**, against the queue's last 10 green runs. It said the same on `main`.
- **A merge queue run draws no side-by-sides** and keeps screenshots only when a job fails. Those pictures are for whoever
  reviews the pull request, whose own run makes them.
- **The Package workflow stays on `main`.** Its builds are what MoonVane updates itself from, and its npm cache is the one
  that pull requests start from.

## Consequences

- A third less machine time per merge, so everyone's runs wait less.
- A commit pushed to `main` past the merge queue isn't tested. If that is ever allowed, the push run has to come back.
