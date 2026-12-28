# 2205. What came before a compact is read from the transcript

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

After Claude Code compacts a conversation, the Agent SDK's reader starts at Claude's summary. A session opened again then
lost every turn from before it, and the summary stood in the chat as a message of the user's
([#2166](https://github.com/snuffish-labs/moonvane/issues/2166)). Snuffish picked a chat that stays whole, with a row
where it was compacted. The reader has no option for that: with its system messages it adds that a compact happened, not
what came before it or how many tokens there were.

## Decision

`wholeConversation` (`packages/core/src/whole-conversation.ts`) reads the transcript itself, and only for a conversation
that was compacted. It gives the SDK's own reader the entries before each compact, so the SDK still says which messages
belong together. What a rewind left behind stays out, and what a compact kept word for word shows once, where it was.

The summary is a message of the session's own. A compact in the middle of a turn stands before that turn, which stays whole.

## Consequences

- Rewind to here works on the turns before a compact too, as Claude Code can copy a session up to any message.
- MoonVane reads two things of the transcript's format that the SDK doesn't promise: the `compact_boundary` entry and
  its token counts. If they change, the chat is as it was before this: it starts at the summary.
- A transcript of 110 MB with five compacts takes about 0.9 s to read, 0.3 s more than before.
- The chat of a session that is compacted while it is open has the row too, since
  [decision 2232](2232-an-open-chat-shows-a-compact-as-a-reopened-one-does.md).
