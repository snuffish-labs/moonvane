# 1814. A finished session is done again by itself, and your word opens one you marked done

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

In real use, sessions that were done got one more message, such as "commit it". Work takes off a done mark that Claude's
word made ([0063](0063-a-session-marks-itself-done.md)), and Claude seldom said a second time that it was finished. So
the session stayed idle and held its place, and the queue stood still
([#1773](https://github.com/snuffish-labs/moonvane/issues/1773)).

A session the user marked done took no message at all
([0078](0078-a-coordinator-acts-only-under-your-word.md)). The coordinator offered a follow-up anyway, and then couldn't
send it ([#1778](https://github.com/snuffish-labs/moonvane/issues/1778)). Three ways were drawn for each, and Snuffish
picked.

## Decision

- **A session a coordinator started keeps Claude's first word through later work.** It is done again when its turn ended
  well, nothing in it waits for the user, nothing it started still runs and its folder is put away as in 0063. A turn
  that was stopped or failed, or a report of something left, holds the mark back.
- **What the user says after they marked a session done opens it.** Their mark goes, the coordinator's message is sent,
  and the session is then done again in the same way. An older word doesn't open it, and neither does a standing rule:
  the mark is the user's own and newer.
- **The mark comes back when Claude never gets the message.** If the message went with the session's process, the word
  stands, so it can be sent again.

A session the user started keeps to 0063: only Claude's word, given anew, marks it done.

## Consequences

- A session can be marked done a turn too early, when Claude ends a turn with work left and doesn't say so. The next
  message to it opens it again.
- The user no longer has to mark a session not done before the coordinator can write to it.
- MoonVane keeps when the user marked a session done. A mark from before that counts as made at the next launch.
