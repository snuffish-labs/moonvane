# 2233. What you write to is named before its number

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

Two repositories you track can both have a #12. An issue's page and the sheets that ask before something is sent said
only the number and the title, so nothing told which one you were about to write to
([#2216](https://github.com/snuffish-labs/moonvane/issues/2216)). Three directions were drawn: the name before the number
(A, recommended), a row of its own (B), or over the title and on the button that sends (C). Snuffish picked A on
2026-12-28.

## Decision

- **The place stands before the number** in the head of an item's page and in the title of every sheet that sends
  something for it: a comment, a move, an edit, letting go of it, its tasks or sub-issues, and what waits to go out.
- **It is the full name:** `owner/repository` for an issue, the project for a work item. The lists say the repository
  without its owner, but two owners can have one of the same name, and here you are about to write to it.
- **It always shows,** also when the list shows one repository or project only and its rows leave the name out
  ([2218](2218-one-place-for-the-whole-window.md)).
- **A long name is cut before the number and the status,** down to its first letters, and is whole on a pointer and to a
  screen reader.

## Consequences

- What waits to go out keeps its project too. A change that an older MoonVane kept has none, and shows its number alone.
- A work item's project is known once the item is read, so until then its page has only the number. Nothing can be
  written to it before that.
- The card that follows a pull request (*follow-opened*) isn't a sheet and stays as it is: its items are in the
  organization of the pull request it names, where a number is one item.
