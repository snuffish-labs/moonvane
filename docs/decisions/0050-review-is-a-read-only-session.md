# 0050. A teammate's pull request review is a read-only session

- **Status:** Accepted
- **Date:** 2026-12-21
- **Amends:** [0012. Claude's first read of a teammate's PR runs in Klådler's own clone](0012-pr-clones.md)
- **Amended by:** [0052. A read-only session can suggest a comment](0052-a-review-can-suggest-a-comment.md)

## Context

Claude's reads of a teammate's pull request are one-shot queries: each answers once and ends, so Ask Claude forgets
between questions, and a review has no row, no split and no life after a restart. Snuffish asked for reviews as sessions
(tracking issue [#785](https://github.com/snuffish-labs/moonvane/issues/785)). An ordinary session there would be unsafe:
the branch is someone else's code, and its settings, hooks and MCP servers run as soon as they load. A query that ends
can't be talked into more, but a session takes messages for days, is resumed and forked, and has a mode to switch.

## Decision

The read becomes a lasting session. It still only reads, and still works in MoonVane's own clone.

- **A read-only session** has Read, Grep and Glob and nothing else. It loads no settings, `CLAUDE.md` or MCP server, has
  none of MoonVane's own tools (surfaces, `phase_done`), and refuses the rest without asking (`dontAsk`). The one-shot
  queries take the same options from the same constant (`READ_ONLY_OPTIONS` in core's `read-only.ts`). Neither gets the
  folder's memory, which its sessions write and which Claude Code gives whatever settings it loads (#1513).
- **It is read-only for good.** The session host refuses a change of mode and a `! <cmd>` run, which would go around
  Claude Code's permissions. It shows no trust card, and trust remembered for the folder doesn't count.
- **Core remembers which sessions are read-only**, by Claude Code session id in `~/.moonvane/read-only/`. A resume or a
  fork of one is read-only whether or not the caller says so, so History can't bring one back with write tools. A
  session that can't be marked stops, and nothing resumes while the marks can't be read.
- **It can't hand off or run a plan as phases.** Both start an ordinary session in the same folder, and a handoff would
  carry what the branch told Claude into a session that can write.
- **The review is the session's own view**, not a new kind of pane tab, so every tab stays a session
  ([0026](0026-workspaces.md)).
- **The session starts at Start review**, with the first read the sync already made as its first turn.
- **One session per pull request.** A push is a turn in it, not a new session.
- **The inbox stays its own area.** Start review creates the session or shows the one that exists.

## Consequences

- Reviews in this form come in later steps (RS2 to RS5). Until then nothing in the window starts a read-only session.
- Claude can't draw a surface or ask with a question card in a review. It answers in the chat.
- Read-only isn't a sandbox: Read, Grep and Glob can open any file you can, outside the worktree too, as the one-shot
  queries always could. Claude has no tool there that sends anything out, and only you post its drafts.
- The marks live beside MoonVane's surface history, not in the profile, since the session host doesn't know the profile.
  Deleting them makes past reviews ordinary sessions again.
- Claude Code itself doesn't know of the marks: `claude --resume` in a terminal, as Back to CLI does, opens the
  conversation with every tool.
