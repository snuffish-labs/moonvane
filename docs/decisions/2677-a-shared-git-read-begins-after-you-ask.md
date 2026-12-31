# 2677. A shared git read begins after you ask

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

A session's start had MoonVane start about 95 git processes, most of them asking what another had just asked. Each start
blocks the main process for 2.5 to 4 ms, and your messages and Claude's words pass through it
([#2667](https://github.com/snuffish-labs/moonvane/issues/2667)). So the readers have to share. But a shared answer can be
too old: a read that began before a commit doesn't have it.

## Decision

- Those who ask the same of a folder at the same moment share one read (`sharedRead`).
- A read under way is never joined, nor waited for. Those who ask meanwhile share one of their own, which begins at once.

Not chosen:

- **Join a read under way, and have each change say that it made it too old.** That starts fewer processes still. But a
  turn's end, a revert, a commit and a push would each have to say so, and one that is forgotten shows an old count that
  nothing explains.
- **Wait for the read under way, and share the one after it.** One process at a time for each folder. But the folder as it was
  when a turn began would then be kept late, with Claude's first edits in it, and Rewind couldn't take those back.
- **Keep an answer for a short time.** The same fault, for longer.

## Consequences

- An answer is never older than the question, whatever changed the folder.
- Readers who ask a few milliseconds apart each start a git, so code that asks several things of a folder should ask them
  together.
