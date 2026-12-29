# 2450. Remember in a worktree holds for its whole repository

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
  answer holds in the repository's own folder and in every worktree MoonVane makes of it.
- **The same settings only.** What is kept is the fingerprint the repository would have with what the worktree loads
  (`worktreeFingerprint`). A changed hook, permission or MCP server asks again.
- **Apart from the folder's own answer.** The repository's folder can load a file from above it that no worktree does. If
  both answers were one, each would replace the other, and the two would take turns asking.
- **Only the last.** As for a folder, a worktree's Remember replaces the one before, so settings you left ask again.
- **A worktree you made yourself** says *this folder*, as before.

What we didn't pick: a second box for the worktree alone, and an *Always trust shop-web* button in place of the box.

## Consequences

- You can't remember one worktree alone. Without the box, the session still keeps its answer
  ([2420](2420-a-session-keeps-its-trust.md)).
- Two worktrees whose branches have other settings can't both be remembered. The sessions in them still keep their answers.
- Settings › Permissions lists it as the repository's folder *and its worktrees*, with Forget. Forgetting the folder itself
  forgets it too, since it covers the folder.
