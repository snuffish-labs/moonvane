# MMMM. A schedule's runs are named after it, and only the latest stays in the list

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [2434. A scheduled run asks before it sends, and only you can schedule one](2434-a-scheduled-run-asks-before-it-sends.md)

## Context

Schedules were used for real on 2026-12-30. Two runs in one folder were both named after the folder, so nothing told
which schedule a question came from ([#2522](https://github.com/snuffish-labs/moonvane/issues/2522)). And each run stayed: fifteen
sessions, most of them runs that were over, held 6.9 GB and all started again at the next launch
([#2521](https://github.com/snuffish-labs/moonvane/issues/2521)).

Snuffish picked the first of three drawn directions for both on 2026-12-31.

## Decision

- **A run is called after its schedule:** the first line of the message, with a clock before it in the sidebar. MoonVane
  gives Claude Code the name as the run begins, so History has it too. You can rename a run as any session.
- **When the next run starts, the one before it goes to History,** as if you archived it: its worktree goes too, unless
  something is left in it. The latest is always there to read and to write in.
- **The schedule counts them.** Its row says how many went there. Those you archive yourself aren't in the count.

## Consequences

- A schedule has one session at the most, and that one takes its memory until the next run starts. Snuffish knew this
  when picking it.
- A run you go on with goes to History as well when the next one starts, unless it works or waits for you then. That time is
  skipped instead.
- Claude Code removes old conversations from its history by itself, so there can be fewer in History than the row says.
