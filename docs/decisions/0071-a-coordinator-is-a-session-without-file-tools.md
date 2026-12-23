# 0071. A coordinator is a session without file tools

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

Snuffish wants one Claude per repository that splits a piece of work into sessions, watches them and says what needs a
person (tracking issue [#1333](https://github.com/snuffish-labs/moonvane/issues/1333), from the prototype approved on
2026-12-23). It works while nobody looks, so what it may do can't rest on its prompt.

Three other shapes were possible. An ordinary session with extra tools could also edit, and would then have to be
trusted not to. A one-shot query per question, as a first read is, forgets between questions and has no conversation to
write in. Claude Code's own agent teams don't start in Agent SDK sessions, and MoonVane wouldn't see their members as
sessions.

## Decision

- **A coordinator is a session.** It runs in the shared session host with a flag, `--coordinator`, and has a row, a chat,
  a session menu and a place in `open-sessions.json` like any other. No second process or list is needed.
- **It has tools for sessions and none for files.** Its query has no built-in tool, no settings, no `CLAUDE.md`, none of the
  memory other sessions wrote and one MCP server, `moonvane-coordinator`. With nothing to read, run or write, it needs no folder trust, no approvals and no mode.
- **Its tools ask main.** Each call goes to main with a number, and main answers with a value or a refusal Claude reads.
  Main already holds the sessions, so it checks each call there, where no prompt can change the answer. A later tool is
  one more `call` in the same message.
- **One per repository**, worktrees counted as the repository they came from. Two would plan over each other. A message
  meant for a second one goes to the first. It runs in the repository's own folder, also when it was started from a
  worktree, which goes once its branch has landed.
- **It runs only while MoonVane runs, and only on a message.** It doesn't poll, and nothing of it lives outside the app.
- **It runs on Sonnet at low effort.** It reads short facts and answers in a few lines. The session menu changes both.

## Consequences

- A coordinator can't look into a file to plan. It knows what you write, what main tells it and what sessions answer.
- What you type after `!` in its chat still runs, since you run it, not the coordinator.
- Work stops being watched when MoonVane quits. The sessions stop then too, so there is nothing to watch.
- Claude Code doesn't know that a conversation is a coordinator's. `claude --resume` in a terminal opens it with every tool,
  as it does a read-only session ([0050](0050-review-is-a-read-only-session.md)). So does History's Reopen, as an ordinary
  session that asks before it acts.
