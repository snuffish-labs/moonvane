# 2872. Run now is a one-time schedule's run, and times are in 24 hours

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [2434. A scheduled run asks before it sends, and only you can schedule one](2434-a-scheduled-run-asks-before-it-sends.md)

## Context

Three small things were left of using schedules for real ([#2523](https://github.com/snuffish-labs/moonvane/issues/2523)):

- Run now on a schedule for a single time left it in the list, to run again at its time.
- When Run now couldn't start, because the last run wasn't over, only the status bar said why, far from where you pressed.
- On a Mac set to 24 hours the time field said 02:41 and the rows "02:41 AM": the field followed the computer, and the
  rows the app's language.

Snuffish picked the first of three drawn directions for each on 2026-12-31.

## Decision

- **Run now is the one run of a schedule for a single time.** The schedule goes once the session is listed. If the
  session can't start, the schedule stays, with why, and still runs at its time.
- **The menu says why before you press.** While the last run works or waits for you, Run now is off, with the reason on a
  line under it. Main sends what those runs do with the list (`goes`), and still refuses a press that comes too late.
- **Every time in MoonVane is in 24 hours,** whatever the computer is set to. `timeOfDay` in `src/renderer/clock.ts`
  writes them.
- **The time in New session is a text field.** Chromium's own takes AM and PM on a computer set to those, and no page can
  change that. It takes 9:30, 9.30, 0930 and 9.

## Consequences

- To run a one-time schedule now and at its time too, you schedule it again.
- Someone used to AM and PM reads 24 hours here.
- The arrow keys no longer change the time an hour or a minute at a time, as they did in Chromium's field.
- Dates still follow the app's language.
