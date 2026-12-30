# 0064. A question in the chat is found by a plain rule

- **Status:** Accepted; one a session's work is stuck on counts and alerts since [9999](9999-a-question-that-holds-up-the-work-counts-and-alerts.md)
- **Date:** 2026-12-23

## Context

Claude can ask with a question card, which Needs you lists. It also asks in plain text at the end of a reply, and that
waited unseen until you opened the session. MoonVane has to tell a question from any other reply. Asking a model would
read more replies right, but costs tokens and time after every turn, and sends the reply once more.

## Decision

- **The rule:** a turn is done, and the last paragraph of its last reply ends in a question mark. The row shows that
  paragraph's last sentence. A question in a code block, in a quote or earlier in the reply doesn't count, nor does a turn you
  stopped or one that ended on a tool call.
- **It waits while it is the last thing in the chat.** Anything sent to the session after it, a `! <cmd>` too, or Claude
  going on by itself, takes the row away. So does archiving the session. A session that has stopped can't take an answer, so its
  question shows again once it is resumed.
- **It is read from the chat, not kept in a file.** The session host finds it in its transcript, which a restart
  reads from Claude Code's own history, so the row comes back as it was.
- **It is quiet.** It isn't in the sidebar's count, the badge, the Dock or the menu bar, ⌥⌘J from another app passes it by, and it alerts nobody, since the
  rule can be wrong. A session whose card waits lists only the card.

## Consequences

- A polite closing question ("Anything else?") gets a row, and a question that ends in a full stop gets none.
- What MoonVane tells a session by itself, such as a push to the pull request it reviews, takes the row away too.
- A row you don't want to answer stays until you write to the session or archive it.
