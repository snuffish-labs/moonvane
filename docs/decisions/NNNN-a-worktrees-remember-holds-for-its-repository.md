# NNNN. Remember in a worktree holds for its whole repository

- **Status:** Accepted
- **Date:** 2026-12-29
- **Amends:** [0072. A coordinator's sessions work in worktrees in the profile, which inherit their repository's trust](0072-worktrees-for-a-coordinators-sessions.md)

## Context

A worktree MoonVane made skips the trust card when its repository is remembered with the same settings (0072). But
*Remember for this folder* on the card of such a worktree held for that worktree alone. To stop the question you had to
start a session in the repository's own folder and tick the box there, which nothing on the card said. Most sessions
work in worktrees, so the box did little where it was seen most.

## Decision

Direction A, *The box means the repository*, which Snuffish picked from three on 2026-12-29
([#2419](https://github.com/snuffish-labs/moonvane/issues/2419)).

- **The box names the repository.** It says *Remember for shop-web and its worktrees, until its settings change*. The
  answer is kept under the repository's folder and holds there and in every worktree MoonVane makes of it.
- **The same settings only.** What is kept is the fingerprint the repository would have with what the worktree loads
  (`worktreeFingerprint`). A changed hook, permission or MCP server asks again.
- **Beside what is remembered already.** A worktree's branch can have other settings than the repository's folder, so
  remembering those doesn't forget the folder's, as [2178](2178-trust-in-your-own-pull-requests-is-remembered-by-repository.md)
  has it for your pull requests. Remember in the repository's own folder still keeps only what that folder has.
- **A worktree you made yourself** says *this folder*, as before.

What we didn't pick: a second box for the worktree alone, and an *Always trust shop-web* button in place of the box.

## Consequences

- You can't remember one worktree alone. Without the box, the session still keeps its answer
  ([2420](2420-a-session-keeps-its-trust.md)).
- Going back to settings that a worktree's card remembered asks nothing, also in the repository's own folder.
- Settings › Permissions lists the repository's folder, and Forget there ends it for all of them.
