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
- A read under way is never joined. Those who ask meanwhile wait for it, and share the one after it.

Not chosen:

- **Join a read under way, and have each change say that it made it too old.** That starts fewer processes still. But a
  turn's end, a revert, a commit and a push would each have to say so, and one that is forgotten shows an old count that
  nothing explains.
- **Keep an answer for a short time.** The same fault, for longer.

## Consequences

- An answer is never older than the question, whatever changed the folder.
- A reader who asks during a slow read waits for that one first, up to twice as long as alone.
