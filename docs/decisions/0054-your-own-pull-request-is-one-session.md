# 0054. Your own pull request is one session

- **Status:** Accepted
- **Date:** 2026-12-22
- **Amends:** [0023. Fixes on your own PR run in Klådler's clone on the PR's branch, and only Push sends them](0023-fixes-on-your-own-pr.md)
- **Amended by:** [2139. Your own pull request opens without a session](2139-your-own-pull-request-opens-without-a-session.md)

## Context

Fix in a session started a new session per reviewer's thread. A pull request with six comments left six rows in the
sidebar, all in one worktree and on one branch, each knowing nothing of what the others had changed. A teammate's pull
request has been one session since [decision 0050](0050-review-is-a-read-only-session.md).

## Decision

Opening your own pull request shows the one session that works on it, and starts it if there is none.

- **It is an ordinary session.** It can edit and commit, asks for approval as any session does, and loads your branch's
  settings. It runs in decision 0023's worktree, and only Push sends its commits.
- **Your pull request shows over its chat.** The breadcrumb's Pull request opens it: the author view, or the review a
  teammate's gets after Start review. The session's own chat stays one press away, since that is where its approvals,
  steps and message box are. The session keeps its Review tab, for what Claude hasn't committed.
- **A fix is a message to it.** Fix in a session and Fix it send the thread there. While a turn runs, it waits in the
  message box's queue.
- **There is no separate session per fix.** Two sessions in one worktree would edit the same files at once. A new session
  in this folder (⌥⌘N) still starts a second one by hand.
- **Settings decides.** Where Settings › Accounts has Claude read no code there is no session, as for a teammate's. The
  author view then opens in Pull requests, for replies.

## Consequences

- Claude knows the fixes it made before when the next comment comes, and the context they fill is shared too. Hand off
  works as in any session.
- Opening the pull request checks its branch out, which only a fix did before. When its session starts again, the worktree
  moves on to what was pushed since, unless it holds commits or changes of its own.
- Git holds a branch in one worktree only, so a second pull request from the same branch gets a local branch with its
  number at the end. Push sends it to the source branch all the same.
- A session you had in that worktree, such as a fix from before this, becomes the pull request's when you open it.
- With code reading off, Fix in a session is refused. Until now it started a session all the same.
- A card can't tell which of several fixes a running turn is on, so every card you sent says how the session is going.
- When its pull request ends, the session says so and stays until you archive it. A review is archived by itself, but
  this one can hold work: commits you never pushed, another branch, a stash, or a message you are typing.
- ⌘L in the review of your own pull request talks to its session, as in a teammate's review. The one-shot question that
  answered without a session is gone, so a review that has none, such as where Claude reads no code, can't ask.
