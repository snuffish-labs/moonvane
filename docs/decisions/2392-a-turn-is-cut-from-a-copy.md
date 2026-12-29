# 2392. A turn is removed by cutting a copy of the transcript

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Snuffish asked whether one turn can be removed from a conversation, where Rewind takes everything after it too
([#2387](https://github.com/snuffish-labs/moonvane/issues/2387)). The turn has to go from the chat and from what Claude
knows, and the later turns stay. The Agent SDK can only cut a conversation's end: `forkSession` and `resumeSessionAt` keep
everything up to a message.

Tried on 2026-12-29 with Claude Code 2.1.358, on Fable 5.2, Opus 5.6, Sonnet 5.6 and Haiku 5.5: a copy whose transcript
lacks a turn's entries resumes, and Claude doesn't know what was in the turn. That held for a turn with a subagent, a
background command or a stop in it, for the first and the last turn, for a second cut and after a compact. The API never
refused the later turns' thinking, which its documentation says it can do when what came before changed.

## Decision

- **The cut is made in a copy,** which the SDK makes. The session itself is never written to, so putting the turn back is
  going on with it.
- **It reads Claude Code's own format,** which can change in any version. So it checks its result: the copy, read through
  the SDK, must have every other message in the same order. If not, or if a result has lost its call, nothing happens and
  the chat says so.
- **A turn that a compact summed up can't be removed.** Claude goes on from the summary, which still tells it.
- **Files stay as they are,** as with a rewind.
- **A coordinator's word goes with the turn it was given in,** and doesn't come back when the turn does. That way round, it
  asks once too often rather than act on something you took back.

What we didn't pick:

- **Hiding the turn from the chat only.** You would think that Claude has forgotten it.
- **Telling Claude to ignore the turn.** It would still take room in the context, and Claude could still go by it.
- **A fresh session with the other turns written out.** Claude would lose its calls and their results.

## Consequences

- Claude reads everything after the gap again once, since the cache holds only what came before it.
- A later answer that mentions the turn stays, and Claude can wonder about it.
- A new version of Claude Code can stop this from working. Then it refuses, and the session is as it was.
- Older models than those tried may refuse a conversation cut this way.
