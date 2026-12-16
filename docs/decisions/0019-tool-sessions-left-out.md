# 0019. History leaves out the sessions other tools run for themselves

- **Status:** Accepted
- **Date:** 2026-12-16

## Context

Snuffish's History on 2026-12-16 was mostly `claude-mem observer` rows
([#334](https://github.com/snuffish/kladler/issues/334)). claude-mem, a Claude Code plugin, starts Claude Code
sessions of its own in folders under `~/.claude-mem/observer-sessions`. They land in Claude Code's history like the
user's sessions, but nobody reopens them. Home's folder list already left out claude-mem's older folders, named only
by a dash and a number (`-2233`).

## Decision

- **A session whose folder lies inside a `.claude-mem` folder, or is named only by a dash and a number, is left out**
  of History and of the folders home offers. Core's `listHistory` drops them, so both lists, and reopening by id,
  follow one rule.
- **Named folders, not a guess from the conversation.** Leaving out sessions with no typed first message would also
  hide the user's own sessions that start with a slash command or a pasted file, and it needs every transcript read.
- **No switch to show them.** Nothing asks for them yet; a hidden folder of the user's own, such as `~/.dotfiles`,
  still shows.

## Consequences

- Another tool that runs Claude Code in its own folder shows up until its folder is added to the rule.
- A session the user ran by hand inside `~/.claude-mem` is hidden too. Claude Code's CLI still resumes it.
