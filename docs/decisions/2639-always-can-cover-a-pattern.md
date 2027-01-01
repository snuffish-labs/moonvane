# 2639. Always can cover every command that starts the same way

- **Status:** Accepted; a path in another worktree amended by [2719](2719-a-review-skills-own-rules-hold.md)
- **Date:** 2026-12-30
- **Amends:** [2301](2301-always-covers-one-kind-of-call.md), where what can't be told is only remembered as itself, and
  [2325](2325-always-is-kept-by-repository.md), where only a press on the card adds one

## Context

Always on many cards covered one command word for word, with a pull request's number or a branch in it. Settings filled up
with rows that never matched again, and the next command of the same kind asked anew. Snuffish asked for a way to allow
a whole group, for any command, and to add and edit them, and picked *Pick it on the card* from three directions.

## Decision

- **A pattern is a command's first words and `*`,** such as `gh api graphql *`. It covers commands that change something too,
  and the card and Settings say so. That is what sets it apart from the kinds of 2301, which say what a call does.
- **The card offers up to two,** from up to three first words that are plain names, and never a program alone: `git *` says too
  little. A program whose first word is what it acts on, such as `rm` or `ssh`, gets none. Where the card's own rule would be one command word for word, the narrowest pattern is picked from the start.
- **Every command in the line has to be covered,** those in substitutions too. Beside them only what changes nothing may
  stand: a `cd` to the same folder, a command that looks, and a filter at the end of a pipe. A command that writes or reads a
  file with `>` or `<`, or that sets a variable first, still asks.
- **What runs another command is no pattern:** `sudo`, `env`, `bash`, `xargs` and the like.
- **What stood over an Always still does.** An "ask" rule of the user's, a hook of theirs, plan mode for what Claude Code
  asks about, a path outside the folder and a command outside the sandbox ask as before.
- **Settings › Permissions adds and edits patterns,** through the window alone, as it removes them. Main reads what was typed and
  takes it only for a repository it lists. A kind that isn't a pattern can only be removed, since its words are MoonVane's.

## Consequences

- `git push *` covers a force push and a push to `main`. Who wants less keeps the kind that the card names first.
- A pattern for a program that runs a project's scripts, such as `npm run *`, covers whatever those scripts do.
- Rows from before stay until they are removed.
