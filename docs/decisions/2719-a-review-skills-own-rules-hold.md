# 2719. What a review skill allows itself holds for its whole review

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [2639](2639-always-can-cover-a-pattern.md), where a path outside the folder always asks

## Context

A real review skill's run on a pull request asked for permission nearly 60 times
([#2683](https://github.com/snuffish-labs/moonvane/issues/2683)). Almost all were plain reads that the skill allows itself, with
`allowed-tools: Bash(git:*)`. Claude Code keeps that for the turn that starts the skill. A long review goes on for as many
turns as its subagents report back in, so from the second turn on it all asked. **Always** couldn't help either: the
commands were `git -C <worktree> grep …`, for which the card offered only the one command, word for word.

## Decision

- **A session that MoonVane started with a review skill gets the skill's own rules as long as it runs.** Its host reads them
  from the copy that Claude Code runs: yours in `~/.claude` first, then the folder's, and that only once you trust the folder.
- **What sends something asks as before,** whatever the skill says. So do your "ask" rules, your hooks and plan mode.
- **A rule for a program alone says too little,** as it does for a pattern. One for all of git counts for the commands that look
  or make something new, such as `git blame` and `git worktree add`, and not for `git reset`, nor with an option that runs a program or writes a file. One for a program such as `rm`,
  whose first word is what it acts on, counts for nothing. Neither does a rule for a tool other than `Bash`.
- **`git -C <folder>` is read as `git`** when that is another worktree of the same repository, for a skill's rules and for a
  pattern. Its folder is then no reason to ask. A path anywhere else in the command still is.

MoonVane decides this on the card. It could hand the rules to the SDK as `allowedTools`, but Claude Code then lets a
`git push` through before MoonVane hears of it.

## Consequences

- A skill you start yourself with `/` in a session keeps Claude Code's own rule, one turn.
- A pattern such as `git checkout *` counts in the repository's other worktrees too, as it did for a session there.
- A skill without `allowed-tools` asks as before, and so do its temporary files and its own scripts.
