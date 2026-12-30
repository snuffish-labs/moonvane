# 9999. A question that holds up the work counts and alerts

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

A question Claude asks in the chat is quiet ([0064](0064-chat-questions-by-a-plain-rule.md)), since many are only an offer
at the end of an answer. So a coordinator's session whose work stood still on a question looked the same from outside as
one that offered something extra, and nobody was told. The direction Snuffish picked for these questions
([#2558](https://github.com/snuffish-labs/moonvane/issues/2558)) says that only a question the work is stuck on alerts.

## Decision

- **Claude says which it is.** `asks` in `report` has `stuck`, which it must give: true only when the work it was given can't
  go on without the answer. MoonVane doesn't guess it from the words.
- **A stuck one counts and alerts as a question card does.** It stands in Needs you under *Your sessions*, with the kind
  *Question*, and in the badge, the Dock, the menu bar and on a paired phone.
- **It is answered in its session,** in the band over the message box. Needs you, the notification and the phone open the
  session and have no answer buttons.
- **It alerts at once,** and once for each question. One that was there when MoonVane started, or that comes back with its
  session, counts without an alert.
- **Every other question stays quiet,** with 0064's rule as it was. So does a stuck one once you mark its session done.

## Consequences

- The coordinator may answer it under your words in its next wake, up to a minute later, so an alert can be about a question
  that is gone when you look. Waiting for that wake would hold back the ones it can't answer.
- A Claude that says `stuck` too often makes noise. The prompt says what it does to you; if it isn't enough, that is the
  place to change.
