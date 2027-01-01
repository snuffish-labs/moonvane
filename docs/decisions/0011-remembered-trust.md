# 0011. "Remember for this folder" holds to a fingerprint of what the folder can run

- **Status:** Accepted
- **Date:** 2026-12-16
- **Amended by:** [2178. Trust in your own pull requests is remembered by repository](2178-trust-in-your-own-pull-requests-is-remembered-by-repository.md),
  [2420. A session keeps the trust you gave in it over a restart](2420-a-session-keeps-its-trust.md),
  [2501. Trust covers what a skill, an agent or a command can run](2501-trust-covers-what-a-skill-can-run.md),
  [2933. Trust holds over the first template MoonVane saves in a folder](2933-trust-holds-over-the-first-template-moonvane-saves.md)

## Context

A folder with project settings asks once per session whether to load them (plan step 5a): its hooks run commands,
its MCP servers start programs, and its permissions can allow tools. The design (README, *Trust a new folder*) offers
"Remember for this folder", so a project the user works in every day stops asking. Remembering a folder for good
would also trust whatever its settings say later, including a hook or an allow rule that a pull or a teammate added.

## Decision

- A remembered folder is kept in Klådler's own `settings.json` (`trustedFolders`) as folder → fingerprint. Only a
  trust card answered with the box ticked adds one; the Settings window can't, and `changeOf` refuses the key.
- The fingerprint (core's `trustFingerprint`) hashes which project files exist and the exact bytes of the files that
  run or allow things: `.claude/settings.json`, `.claude/settings.local.json` and `.mcp.json`. Any change there asks
  again. Editing `CLAUDE.md`, skills, agents or commands does not, since those are instructions the session still runs
  under the user's permissions, and they change all the time.
- The session's own process decides: main passes the remembered folders to each session as `KLADLER_TRUSTED` (vc
  removes it from its environment), vc compares the fingerprint it takes just before it would ask, and when the user
  ticks the box vc sends main the fingerprint of the settings the card showed (`HostMsg` `trust`). A remembered yes
  posts a notice in the chat, so it is never silent.

## Consequences

- A teammate's change to a folder's hooks, MCP servers or permissions always shows a trust card again.
- A malicious `CLAUDE.md` change in a remembered folder loads without asking; the user's own permission rules and
  approval cards still apply to what it asks Claude to do.
- Settings › Permissions › Trusted folders lists the remembered folders, each with Forget.
