# NNNN. The merge queue doesn't test the same files twice

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [2619. `main` is checked in the merge queue, not again after the merge](2619-main-is-checked-in-the-merge-queue.md)

## Context

The merge queue tests each pull request on top of the latest `main`. The pull request's own run does the same with the
`main` of the moment it began. When nothing has merged in between, both test the very same files. That was so in 18 of the
39 green queue runs of 2026-12-31, and each took about 5 minutes.

## Decision

When a pull request's jobs have all passed, `check` uploads an artifact named by the git tree it tested,
`tested-<tree>`. A queue run's `scope` job looks for one with its own tree. If there is one, the other jobs are skipped and
`check` is green. A tree names every file with its contents, the workflow's included, so nothing untested can get in.

- Only a run of this repository's own branches counts, never a fork's.
- A pull request that only changes prose leaves no mark, since its jobs didn't run.
- When GitHub doesn't answer, or the mark couldn't be left, the queue tests everything.

## Consequences

- Every queue run starts with `scope`, which holds the other jobs back for some 10 seconds, or longer when every machine
  is taken.
- A test that fails now and then has one chance less to show itself.
- A queue run that skips its jobs measures no performance, so the trend compares with the last 20 green runs instead of
  10 and leaves out those without numbers.
