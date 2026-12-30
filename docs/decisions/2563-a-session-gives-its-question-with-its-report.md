# 2563. A session gives its question with its report, and MoonVane asks it over the message box

- **Status:** Accepted; one the work is stuck on counts and alerts since [9999](9999-a-question-that-holds-up-the-work-counts-and-alerts.md)
- **Date:** 2026-12-30

## Context

A session that a coordinator started ended with "Want me to change the title?" as plain text, and its report to the
coordinator stood right under that. Snuffish couldn't tell that it was a question, or where to answer it. The session's
prompt said how to report and what not to do unasked, but never how to ask, so what was left over became an offer at the end of the
answer. MoonVane found the question by its rule ([0064](0064-chat-questions-by-a-plain-rule.md)), and showed it only as
"Asked you".

Snuffish picked B from three drawn directions
([#2558](https://github.com/snuffish-labs/moonvane/issues/2558)):

| Direction | What it costs |
| --- | --- |
| A. Claude's own question card | It holds the turn open, always alerts, and the coordinator can't answer it under your words. |
| B. MoonVane asks over the message box | Claude has to give the answers with its report, or there are no buttons. |
| C. The question ends the turn, under the report | It is still in the chat, and scrolls away with it. |

## Decision

- **`report` takes `asks`:** one question on one line and up to three answers. The prompt says to give a closing question
  there, to leave it out of the closing words, and to ask only what isn't settled already.
- **The band over the message box asks it,** as "#4215 asks you", with a button for each answer. The turn is over, and the
  coordinator can answer under your words as before.
- **A button sends its words as your message,** and leaves what you were writing. Nothing is picked for you, and what you
  write instead answers it too.
- **It waits until something is sent to the session or it reports again,** also when Claude goes on by itself in between. Since
  when it waits, and that it was passed on, stay as they were. The question a reply merely ends on still goes by 0064.
- **A session isn't done while it waits,** also when Claude called `work_done` in the same turn.
- **A paired phone shows it** after Claude's words, without the buttons.
- **A question Claude only wrote stands there as well,** without buttons. MoonVane doesn't guess the answers.
- **A report with an answer that is a command is refused.** A line that starts with `/` or `!` would run as one.
- **It counts and alerts no more than before.**

## Consequences

- Whether a session gives `asks` is up to its prompt. When it forgets, you type the answer.
- Claude words the answers. "Yes, merge it" is your word in that session once you press it, as if you typed it. The card for a
  push, a merge or anything sent still comes ([0090](0090-a-coordinators-session-asks-before-it-sends.md)).
- The question isn't in Claude's answer, so the report has it in a row "Asked" once it no longer waits.
- A session no coordinator started has no `report`, so nothing changes there.
