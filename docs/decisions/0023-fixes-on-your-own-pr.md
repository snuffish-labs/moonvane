# 0023. Fixes on your own PR run in Klådler's clone on the PR's branch, and only Push sends them

- **Status:** Accepted
- **Date:** 2026-12-17

## Context

Snuffish chose *Your own PR* (canvas page *F*, board *1*) on 2026-12-17; it is M6 in the
[build plan](../design/plan-done.md#m6--your-own-pr). Fix in a session runs Claude on the pull request's source branch with
a reviewer's thread as its first message. That session must change code and commit, which the first read of a
teammate's PR never does ([decision 0012](0012-pr-clones.md)). Two places could hold the branch: the user's own
checkout of the repository (found or picked per repository), or Klådler's own clone from M3. And the rule holds:
nothing reaches Azure DevOps until you press for it.

## Decision

- **The fix session runs in a worktree of Klådler's own clone**, one per pull request, on a local branch named after
  the PR's source branch, at the PR's head. It is an ordinary session in that folder: your own branch's project
  settings load, as they would in your checkout.
- **The worktree has no remote and holds no sign-in.** The clone is fetched by URL with the sign-in as a header for
  that one command, as M3 does, so a `git push` from the session has nowhere to go.
- **Only Push sends the commits**, from Klådler, with the sign-in for that one command, and never forced. If the
  branch moved on Azure DevOps since, Push is refused and says so.
- The first message asks Claude to fix the thread and commit, and not to push or reply; replies are drafts you post.

## Consequences

- No setup: any PR in Yours can be fixed without telling Klådler where your checkout is.
- The worktree is a fresh checkout: dependencies the fix needs (such as `node_modules`) are installed there, once
  per pull request, by the session.
- Your own checkout doesn't see the fix until you pull the branch after Push. Fixing in your own checkout instead is a
  follow-up if the fresh checkout gets in the way.
- A git credential helper set up for the whole machine could still let a session push by URL. The worktree without a
  remote and the first message are the guard, not a sandbox.
