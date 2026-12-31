# 2772. A scheduled time waits for the usage limit, and is skipped while the run before it isn't over

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [2434. A scheduled run asks before it sends, and only you can schedule one](2434-a-scheduled-run-asks-before-it-sends.md)

## Context

Schedules were used for real on 2026-12-30. Two times that a schedule comes to while it can't run looked wrong:

- **The usage limit was full** ([#2516](https://github.com/snuffish-labs/moonvane/issues/2516)). The session started, failed at
  its first request and stood there as Idle, with its work not done.
- **The run before it still waited for you** ([#2518](https://github.com/snuffish-labs/moonvane/issues/2518)). The time was
  held, so the next run started the moment you answered the first, hours late and on what you had just looked at.

Snuffish picked the first of three drawn directions for both on 2026-12-31.

## Decision

- **A full limit holds a time.** Nothing starts. The row says until when, and the schedule runs once when the limit opens,
  also when more than one of its times passed. It isn't in Needs you: there is nothing for you to do.
- **The limits that hold are the 5-hour one and the 7-day one.** A weekly limit on one model doesn't, since
  a schedule may run on another.
- **A run that isn't over skips the time.** The next run is the one after. The row says which time was skipped, until
  the schedule runs again. This replaces "held, and then runs once" in 2434.
- **A schedule for a single time that was skipped stays,** and says so, so you can still press Run now.
- **The limit comes first.** A time that comes while the limit is full waits, whatever the run before it does. When the
  limit opens and that one isn't over, the time is skipped then.
- **The limit is open again once Claude lets a session work,** also before the reset, as after an upgrade. Extra usage
  that you pay for counts as that.
- **Run now goes ahead while the limit is full.** It is your press, and the reading can be older than an upgrade of your plan.

## Consequences

- MoonVane knows that a limit is full from the sessions it runs. The first to find out still fails, also when it is a
  scheduled one.
- A time that is due because MoonVane was closed counts as any other: it is skipped when the run before it still waits.
