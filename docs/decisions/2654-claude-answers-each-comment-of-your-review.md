# 2654. Claude answers each comment of your review

- **Status:** Accepted
- **Date:** 2026-12-30
- **Amended by:** [2663. An unchanged file shows for the answers on it](2663-an-unchanged-file-shows-for-its-answers.md)

## Context

Request changes sends all your comments as one message, and Claude replied to them as one text. To know what became of a
comment you compared that text with the diff yourself, and one that Claude skipped or disagreed with was easy to miss
([#2556](https://github.com/snuffish-labs/moonvane/issues/2556)).

## Decision

- **The message numbers your comments and asks for an answer to each**, by the tool `answer_comments`: fixed, not fixed or
  disagrees, with why and where to look. The tool needs no card, as it only shows you something.
- **The comments and answers are kept with the session**, not in a file of their own, so they come back with it and go
  with it.
- **Only you settle a comment.** That Claude says it fixed one doesn't. Approve settles all of them.
- **A reply is a draft like any other comment**, and goes with your next review rather than at once, so Claude isn't
  interrupted by one at a time.

The other choices were to read the answers out of Claude's text, which has no fixed form to go by, and to have MoonVane
judge from the diff whether a comment was fixed, which a changed line doesn't show.

## Consequences

- Claude can still leave a comment without an answer. It is listed as such, and the tool tells Claude which are left.
- A comment that you approve with gets no number and no answer.
- An answer is Claude's own word. The card links to the change, so you can see for yourself.
