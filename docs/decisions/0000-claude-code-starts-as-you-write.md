# 0000. Claude Code starts as you write

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

A new session's first answer waits for Claude Code's own start: plugins, hooks and MCP servers. With the real Claude Code on a
Mac your message reached it 1.6 s after Send in a new session, and 1 to 2 ms after in one that runs
([#2672](https://github.com/snuffish-labs/moonvane/issues/2672)). MoonVane can't shorten that start, only begin it sooner.

## Decision

- Claude Code starts at your first key in New session's message box, in the folder that is picked. Snuffish picked this on
  2026-12-31 from three drawn directions.
- The process belongs to no session until you send. The session then takes it over, so Send never starts a second one.
- It is only taken when all that a start goes by is the same: the folder, its settings, what you trust, the sign-in and the
  arguments. The mode and the model are set on it.
- It ends at a trust card, before any Claude Code runs in the folder. The session asks once you send.

Not chosen:

- **When New session opens.** That is also what you look at between sessions, so Claude Code, its hooks and its servers would
  start each time it shows.
- **One kept ready in each folder you work in.** An idle Claude Code for each folder, of about 200 MB, with nothing asked.
- **A hidden session in the list**, which Send would show. Every place that reads the list would have to leave it out, and one
  that forgets shows, counts or brings back a session you never started.

## Consequences

- A start you walk away from ran the folder's hooks and servers for nothing. It used no tokens.
- A message shorter than the start still waits for the rest of it.
- A new worktree has no folder until you send, so a session there starts as before.
- A new argument of a session's start is compared by itself. What a start reads from elsewhere has to be added to the key in
  `src/main/main.ts`, or a process that started with the old one would be used.
