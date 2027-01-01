# 0017. Handoffs start a fresh session, written by a read-only fork and kept git-ignored in the repo

- **Status:** Accepted
- **Date:** 2026-12-16

## Context

Snuffish asked on 2026-12-16 for *Handoffs between phases* (canvas page *I*) to be planned; it is M4 in the
[build plan](../design/plan-done.md#m4--handoffs-between-phases). A long plan in one session fills its context, and Claude
Code then compacts it: a summary Claude writes for itself, which you can't see or edit, and which keeps whatever the
session got wrong. The idea is to run the plan as a chain of sessions, one per phase, each started from a short
handoff that you can read and change. Four choices in it could reasonably go another way.

## Decision

- **A handoff starts a fresh session**, a `query()` with no `resume`, whose first message is the handoff. It isn't a
  compacted or resumed one: the point is a lean context that holds only what the handoff says. The earlier session
  stays as it was, and "Ask phase N" reaches it as a fork.
- **A fork of the ending session writes the handoff.** It is the ending session resumed with `forkSession`, read-only
  tools (`Read`, `Grep`, `Glob`) and structured output (`outputFormat` with a JSON schema for the outline), the same
  way the first read of a PR runs ([decision 0012](0012-pr-clones.md)). The fork knows everything the session did,
  while the session's own chat and transcript stay unchanged, and the outline comes back as checked data rather than
  prose to parse. Klådler adds what it checks itself (branch, tests, PR) instead of trusting Claude's account of them.
- **Handoffs are saved in the repo, git-ignored** (Snuffish, 2026-12-16), as `docs/handoffs/<plan>/` in the session's
  folder, so they sit beside the plan they belong to and a later session can read them. Klådler ignores them by
  adding that path to the repository's `.git/info/exclude`, never to a tracked `.gitignore`: Klådler doesn't edit
  files the user commits.
- **The next phase starts on its own by default**, showing the handoff at the top with Stop and Edit (Snuffish,
  2026-12-16). "Ask each time" is a setting in Settings › Sessions (HO4a).

## Consequences

- Each phase pays for a fresh start: the new session reads the files the handoff names again.
- A handoff that leaves something out loses it for the next phase. The sheet (HO1c) and Stop and Edit are the guard,
  and the earlier session stays one fork away.
- A clone of the repository elsewhere doesn't have the handoffs, since git ignores them.
