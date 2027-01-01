# 2434. A scheduled run asks before it sends, and only you can schedule one

- **Status:** Accepted; amended by the records named below
- **Date:** 2026-12-29
- **Extends:** [0090](0090-a-coordinators-session-asks-before-it-sends.md) to sessions that start on a schedule
- **Amended by:** [2507. A scheduled run asks before it opens another app, also one you always allow](2507-a-scheduled-run-asks-before-each-app.md);
  [2772. A scheduled time waits for the usage limit, and is skipped while the run before it isn't over](2772-a-scheduled-time-waits-for-the-limit-or-is-skipped.md);
  [2790. A schedule's runs are named after it, and only the latest stays in the list](2790-a-schedules-runs-are-named-after-it.md);
  [2808. Schedule asks for trust first](2808-schedule-asks-for-trust-first.md);
  [2872. Run now is a one-time schedule's run, and times are in 24 hours](2872-run-now-is-a-one-time-schedules-run-and-times-are-in-24-hours.md)

## Context

A session can start on a schedule while MoonVane is open ([#2376](https://github.com/snuffish-labs/moonvane/issues/2376)).
Snuffish picked that what a run may not do by itself waits in Needs you. In Accept edits or Auto that leaves little that
waits: a push or a comment on GitHub would go out with nobody there to see it.

A schedule is also a way in. Its message goes to Claude as yours, in a mode that was picked once, so a session that could
write one would give itself a run in Auto.

## Decision

- **A run asks before it sends, whatever its mode.** It gets the hooks of a coordinator's session: a push, a merge or a write
  to GitHub or Azure DevOps opens a card and waits. So does a claude.ai connector's tool whose name doesn't say it only
  reads, such as one that sends a mail, since a session on [Claude Code's own login](2408-a-session-can-use-claude-codes-own-login.md)
  has your connectors. A coordinator's sessions get that too. What you pressed Always for goes on, as it does there.
- **It stays so for as long as the session is there,** also after a restart and once you write in it.
- **Its mode is the one that counted when you scheduled it.** With *Default mode* main reads the mode of your settings
  then and keeps that. A run can edit those settings, and the next one would start in what it wrote. A mode MoonVane doesn't
  offer, `bypassPermissions` above all, becomes *Ask first*.
- **Only the window can schedule.** Claude has no tool for it. The file is encrypted with the system's keychain, as
  [Always](2325-always-is-kept-by-repository.md) is, and one that something else wrote runs nothing. Without a keychain
  the schedules last until you quit.
- **One run of a schedule at a time.** While one works, waits on a card or was cut off by a quit, the next is held, and then
  runs once. So is it for a run whose session couldn't start, which goes on with a Restart or the next launch. A run
  that is stuck on the first day doesn't have four more beside it by Friday.
- **At most once.** The next time is saved before a run starts. After a crash in between, that run is lost, which is
  better than doing the work twice.
- **Trust is asked as always.** A run in a folder whose settings you don't trust, or that changed since, waits for your answer
  before Claude hears anything.

## Consequences

- What 0090 can't see still goes: a script that pushes, or a tool of an MCP server of your own whose name says nothing of GitHub or Azure
  DevOps. In *Ask first* a card stands before both, unless a rule of yours allows them.
- A run opens another app on the computer only after your yes on a card, or your Always for that app
  ([decision 2405](2405-you-allow-each-app-claude-uses.md)). What a click there sends, MoonVane can't tell.
- A session you start again from History is one you started, so it sends as its mode says.
- A run may work for as long and cost as much as any session. The usage limits and their banner are the same.
- A held schedule waits for you: go on with the session of its last run, or archive it.
- MoonVane doesn't wake the computer. A run that was missed starts once when MoonVane is open again.
