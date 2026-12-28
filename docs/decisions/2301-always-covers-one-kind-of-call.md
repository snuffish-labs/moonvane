# 2301. Always stands on every approval card, and covers one kind of call

- **Status:** Accepted
- **Date:** 2026-12-28
- **Amends:** [0090](0090-a-coordinators-session-asks-before-it-sends.md), whose card offered no Always, and
  [2260](2260-a-coordinator-passes-on-a-push-you-ask-for.md), where the card stays each time

## Context

A session that a coordinator started asked before each push, and its card had no Always. An edit had none either, since
Claude Code only suggests switching to Accept edits there. Snuffish, 2026-12-28: "I dont want to manually approve all
these all the time", and an Always on every card.

Where there was one, it saved the rule Claude Code suggests. For a push that is `git push *`, which covers a force push
and a push to `main` too. For `gh pr merge` it is `gh pr *`.

## Decision

- **Every approval card offers Always,** those of a coordinator's sessions too. The first call of each kind still asks, in
  every permission mode.
- **MoonVane remembers it, not Claude Code.** The core keeps what you allowed and answers the next such call itself, so
  it can be taken back while the session runs.
- **What sends is told apart by what it does.** A push of the session's own branch, a force push, a delete, and a push to
  another branch or the default one are each a kind of their own, for one address. So are `gh pr merge` and
  `gh pr merge --delete-branch`. `push-kinds.ts` asks git which branch and address a push means, since the words often
  don't say.
- **A session's own branch is the one checked out when it pushes,** unless that is the default branch. Its name doesn't
  count, since the next session has another. Where the remote doesn't say which branch is its default, as when you added
  it by hand, any could be, so there an Always covers that one branch by name.
- **Known options only.** A command of `gh` or `az` is a kind only with options from a list, in the repository that the
  folder's remotes name. Any other option can send elsewhere, post a file or skip what protects a branch.
- **A command line passes only when each part of it does.** Beside what sends, only a commit and commands that just look
  are known. Any other could change what is sent after it was read.
- **What can't be told is remembered as itself:** the same text, in the same folder, and on the same branch when it sends. So
  is a call that a hook of yours asks about, since that hook may have a reason an earlier Always didn't know.
- **An edit covers the session's folder,** but not `.git`, `.claude`, `.mcp.json` and such, which decide what may run.
- **An "ask" rule of yours stands.** Claude Code mostly doesn't say that one made it ask, and says as little of a long
  command line. So the host reads those rules itself before each turn, to tell the two apart.
- **For anything else the rule Claude Code suggests is the kind,** such as `Bash(npm test *)`.

## Consequences

- A card that waits already stays when you press Always on another. What it is about can have changed since, and you may
  be denying it.
- **Three cards have no Always.** One is where an "ask" rule of yours in Claude Code's settings made it ask: that rule
  stands. It is missing too while those rules can't be read. One is a plan that Claude wants to leave plan mode with. The
  last is a call that a hook of yours changed after you allowed it.
- In plan mode an edit still asks, whatever you allowed. A push in a coordinator's session passes there.
- What 0090 can't see, such as a script that pushes, still goes as the permission mode says.
- A git hook of the repository runs with a push that passes, as it does after an Allow.
- In Auto, Claude Code's own check comes first, and no longer hears of an Always.
