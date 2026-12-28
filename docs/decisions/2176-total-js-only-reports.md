# 2176. The renderer's total JS only reports

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

[Decision 0021](0021-performance-budgets.md) gave the renderer's total JS a budget that fails the build, set about 5 %
over its size. In practice each pull request raised the budget to just above its own size, so two that passed alone
failed together in the merge queue. Of the 95 queue runs that failed between 2026-12-23 and 2026-12-28, 32 failed on the
bundle budget, 22 of them on the total alone. The median was 958 bytes over. 58 of 362 commits on `main` changed
`perf-budgets.json`.

The budget didn't hold the total back either: it went from 1.62 to 2.67 MB in four days. Most of it loads only when a
view is first opened, so it says little about what a person waits for.

Snuffish picked this on 2026-12-28 ([#2170](https://github.com/snuffish-labs/moonvane/issues/2170)).

## Decision

- **The total has no budget.** CI prints it with the other sizes, and the trend on `main` compares it with the last 10
  runs.
- **First paint, the largest chunk and the syntax colours keep theirs**, and still fail the build. First paint's is set
  5 % over today's size again.
- **A pull request that has to raise a size budget sets it about 5 % over the new size**, as 0021 says, not just above
  it.

The rest of 0021 stands.

## Consequences

- Most pull requests no longer touch `perf-budgets.json`, so they no longer conflict or fail together over it.
- The total can grow without stopping anyone. Someone has to look at the trend to see it.
- First paint can grow by 5 % before a pull request has to say why.
