# 0021. Performance budgets fail the build; trends only report

- **Status:** Accepted; its total JS budget superseded by [2176](2176-total-js-only-reports.md)
- **Date:** 2026-12-16

## Context

The health audit of 2026-12-16 ([#371](https://github.com/snuffish/kladler/issues/371)) could only estimate how
Klådler's performance had changed, because nothing measured it. #398 then made the smoke test time startup, with loose
budgets of 5 s and 8 s against about 0.6 s and 0.9 s measured on CI. The renderer's main chunk was 754 kB, past Vite's
500 kB warning, and nothing checked memory at all. Snuffish moved *Performance budgets* out of Ideas into milestone M5
([#421](https://github.com/snuffish/kladler/issues/421)).

## Decision

- **One file holds every budget.** `perf-budgets.json` at the repository root lists each measured number and its
  limit: startup to the window shown, startup to resumed sessions ready, memory of main, of the renderer and per
  session, the renderer's total JS and its largest chunk. A change to a budget shows in one diff, with the reason in
  its PR.
- **Budgets fail the build.** CI checks each number against its budget and fails when one is over.
- **Trends only report.** On `main`, CI compares each number with the median of the last 10 runs and writes the change
  to the job summary. It never fails on a trend, because CI runners are too noisy for that. A trend is for spotting
  creep before it reaches a budget.
- **Measured where it's real and repeatable.** Startup and memory come from the smoke test, which launches the built
  app on CI's Linux runner. Bundle sizes come from the build output.
- **Budgets come from data.** A time or memory budget is set from at least 10 CI runs, at about 1.5 × the slowest, so
  runner noise doesn't fail a build. A size budget starts at today's size plus about 5 %, and only goes down when the
  code shrinks.

## Consequences

- A PR that makes startup, memory or the bundle clearly worse fails CI, and has to say why, either by fixing it or by
  raising a budget in `perf-budgets.json`.
- Small regressions under a budget don't fail anything. They show only in the trend on `main`, so someone has to look.
- Numbers are from a Linux runner, not a Mac. They show changes, not what a user's machine feels.
