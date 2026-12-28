# 2230. Drafts follow their lines only on screen

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

Any push took every draft comment on a pull request off its line and put it above the files, where it had only Discard
([#1861](https://github.com/snuffish-labs/moonvane/issues/1861)). Snuffish picked from three drawn directions that a draft
follows its line, and that one whose line changed or is gone waits above the files. Finish review already said where each
comment goes after a push, since main works that out when it posts.

## Decision

**The window works out where each draft's line is now, to show it there. The kept draft never changes for it.**

- A draft keeps the line and the commit it was written on, also after Edit, which changes only its words. Main finds its
  line again from those when it posts. So a mistake in the window can show a draft in the wrong place, but can't send it
  to one.
- Both use the same function, `landingOf`, on the changes between the push it was written on and the one Files shows.
- What the window can't place waits above the files and says why: its line changed, its push isn't listed, the changes
  couldn't be read, or it is on a removed line. A rebase can move a removed line, which the changes between two pushes
  don't tell.
- A comment written while Files compares older pushes is kept on the newer of those, whose lines it shows, and not on the
  latest.

What was turned down:

- **Moving the kept draft to its new line.** Each push would build on the last guess, and the version you read is lost,
  which is where a comment on a changed line goes.
- **Asking main for the places.** It would read the pushes once more for what the window can already ask for.

## Consequences

- A review with drafts from before a push reads one more comparison for each push they were written on.
- To move a draft to another line you still write it again there.
