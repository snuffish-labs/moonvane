# 0063. A session marks itself done when Claude says so and MoonVane agrees

- **Status:** Accepted. For the sessions a coordinator started, commits that aren't pushed no longer hold the mark back
  ([0084](0084-the-order-to-land-in-comes-from-git.md)), and one is done again after later work without Claude saying so
  once more ([1814](1814-a-session-is-done-again-and-your-word-opens-one.md)). A merged pull request counts as Claude's
  word ([2928](2928-a-merged-pull-request-marks-its-session-done.md)).
- **Date:** 2026-12-23

## Context

A session was marked done only by you (⌘D), or when a review went out. Snuffish asked for sessions to be marked done when
all their work is. Git alone can't tell: a session that has pushed may be halfway. A merged pull request can, but late,
and MoonVane follows pull requests only in Azure DevOps. Claude knows what was asked, but may say it too early.

## Decision

- **Claude says it, MoonVane checks.** Snuffish picked this on 2026-12-23 over git alone, a merged pull request and a
  button that asks first. Claude calls the `work_done` tool when everything asked for in the session is finished.
- **The checks:** the turn has ended, nothing in the session waits for you, and its folder has nothing uncommitted or
  unpushed. A folder git can't read holds the mark back.
- **Claude's word holds until it gets something to do again.** When only a commit or a push is missing, the session is marked once you
  make it, also with `! git push`.
- **Your next message takes the mark off,** also one sent into a running turn, since there is work again. Your own mark stays until you take it off, as before.
- **The tool doesn't ask for a commit or a push.** Its prompt says so, so that Claude doesn't make one for the mark.

## Consequences

- A session where you only asked a question isn't marked, since Claude is told not to say it then.
- Sessions that share a folder hold each other back: one with uncommitted files keeps the other from being marked.
- Every session's system prompt is a paragraph longer. Read-only sessions don't get the tool.
