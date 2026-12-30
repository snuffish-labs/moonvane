# 2420. A session keeps the trust you gave in it over a restart

- **Status:** Accepted
- **Date:** 2026-12-29
- **Amends:** [0011. "Remember for this folder" holds to a fingerprint of what the folder can run](0011-remembered-trust.md)
- **Amended by:** [2501. Trust covers what a skill, an agent or a command can run](2501-trust-covers-what-a-skill-can-run.md)

## Context

*Trust and load* without *Remember for this folder* counted until the session's process ended. After every restart of
MoonVane each open session asked again about settings that you had just said yes to. Snuffish asked why on 2026-12-29,
and wanted it to stop.

A resumed session asked because nothing told how it had run before: it may have had *User settings only*.

## Decision

- **A yes stays with its session.** MoonVane saves the fingerprint of the settings you trusted with the session in
  `open-sessions.json`. The session's next start skips the card while the folder has that fingerprint, and the chat says
  so. The fingerprint is 0011's, so a changed hook, permission or MCP server asks again.
- **Only a yes is saved.** *User settings only* saves nothing and asks again at the next start, as before.
- **A card that opens ends the yes from before.** So a no to changed settings also holds if they change back.
- **For that session alone.** A new session in the folder asks, and so does one continued from it or reopened from
  History after you archived it.
- **Forget takes it away too.** Forgetting a folder in Settings › Permissions ends it in the sessions of that folder and
  of the worktrees MoonVane made of it. Otherwise those would go on loading what you no longer trust.

## Consequences

- Trust given to one session isn't listed in Settings. Archiving the session ends it.
- Like a remembered folder, it doesn't notice a script that changed behind the same hook.
