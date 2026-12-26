# 1804. Take back asks what happens to a turn that is running

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

Taking back a message that a coordinator sent
([0078](0078-a-coordinator-acts-only-under-your-word.md)) told the session only once its turn was over. In real use the
session was working on that very message, so it finished and committed what the user had just taken back
([#1772](https://github.com/snuffish-labs/moonvane/issues/1772)). Three ways were drawn: stop the turn at once, ask
first, or let the turn end and say so more clearly. Snuffish picked asking first.

## Decision

- **Main says whether the message is at work.** Take back changes nothing while a turn of the session has it, and
  answers with how long that turn has run and what it has committed.
- **The window asks once.** Stop it now ends the turn and then tells the session. Let it end its turn tells it after, as
  before. Don't take back leaves the message standing.
- **The answer is for that turn.** It names the turn it was asked about. When another one runs by then, main asks again.
- A message that no turn is at work on is taken back at once, without a question.

## Consequences

- Taking back can now stop a turn, which 0078 said it never does. It still undoes nothing: commits and edits stay.
- What a turn had begun when it was stopped can be left half done in the folder.
- Taking back a message at work takes one more key.
