# 0044. A past decision is copied as a record, not written to the repository

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

History knows what each answered surface decided, and issue 716 asks for one-click export as a decision record: to the
clipboard, or as a new `docs/decisions/NNNN-<slug>.md`. Many repositories have no `docs/decisions/`, and those that
keep records number and name them in their own ways. The text comes from Claude and the user, so as a file name or a
path it would need checks of its own.

## Decision

- **Copy as decision record copies Markdown.** It has the shape of the records here: Status, Date, Context, Decision,
  Options considered and Consequences. MoonVane writes no file.
- **The record has no number.** The user, or Claude when it is pasted into a session, gives it the next one where it
  lands.
- **The button is in History, not on the stage.** A blocking surface leaves the stage once it is answered, so History is
  where a settled decision can be found.
- **Text from Claude and the user stays text.** `decisionRecord` (`src/renderer/history/decision-record.ts`) keeps each
  field on one line and escapes what would start a link, an image, HTML or emphasis. Code in backticks stays code.

## Consequences

- It works the same in every repository, and no path or file name comes from a decision's text.
- Pasting, naming the file and adding it to an index are left to the user.
- Writing the file from MoonVane would need the repository's folder, its numbering and a check of the path in main. That
  is a new decision if copying turns out not to be enough.
