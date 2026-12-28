# 2232. An open chat shows a compact as a reopened one does

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

A session opened again shows a *Compacted* row where Claude Code compacted its conversation
([decision 2205](2205-what-came-before-a-compact-is-read-from-the-transcript.md)). While the chat stayed open there was no such
row, only `/compact` as a message of yours ([#2214](https://github.com/snuffish-labs/moonvane/issues/2214)). Of three
directions Snuffish picked *The same row, right away*: the row stands there at once, so a restart changes nothing.

The pick didn't say what a `/compact` looks like that you stop, or that fails. With the Agent SDK against a made-up API,
Claude Code ends both as a turn that is done, with "Compaction canceled." or the error as Claude's words. When it can't
compact by itself, it tells only the SDK, and goes on in the turn.

## Decision

- Your `/compact` is taken for a compact as it is sent, before Claude Code says that it runs. Its message stays in the
  host's transcript until the turn is over, and the summary then takes its place.
- A compact in the middle of a turn stands before that turn, as decision 2205 has it.
- A `/compact` that you stopped or that failed is a message of yours again, and its turn ends as any stopped or failed turn
  does, for a plan and a coordinator too. It has no Rewind to here, as Claude Code stores it as a
  command and not as a message.
- When Claude Code can't compact by itself, a notice says why, once in a turn.

## Consequences

- What you wrote after `/compact` isn't in the chat once it is done.
- Claude Code's transcript has a stopped or failed `/compact` only as a command, which a chat opened again leaves out, as it
  does every command. That turn is gone then, and so is the notice.
- `/compact` in a conversation without messages never runs. It is your message, with Claude Code's own "Error: No messages to
  compact" under it.
