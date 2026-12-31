# 2785. A slash starts Claude Code to list its commands

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

Only a running Claude Code knows which commands and skills a folder offers. On New session one starts at your first key
([2711](2711-claude-code-starts-as-you-write.md)), but not for a new worktree or a set time, whose session can't use it. So `/`
had nothing to list there.

## Decision

- **The `/` menu on New session lists what the Claude Code that starts there offers.** The list is kept for that folder while
  New session shows, also once that Claude Code has ended.
- **For a new worktree or a set time, one starts once a word starts with `/`**, in the folder that is picked. The line under the
  buttons doesn't show, since nothing is ready for the session, and it ends once it has listed them. A path in a `!` line or a code block starts none.
- **A coordinator and a cloud session list nothing.** The coordinator runs in a Claude Code of its own, and what claude.ai offers
  isn't known here.

Not chosen:

- **Reading the command and skill files ourselves.** That leaves out Claude Code's own commands, and would have to follow its
  rules for plugins, settings and names.
- **Starting one at the first key everywhere.** Most messages have no command, and that start would be for nothing.

## Consequences

- A path such as `/tmp/log` in a message for a new worktree starts one too. It runs the folder's hooks and servers, and uses no
  tokens.
- A new worktree lists the commands of the folder it is made from, also those in files that aren't committed.
