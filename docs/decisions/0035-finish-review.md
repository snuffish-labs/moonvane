# 0035. Finish review replaces Post and the votes in a pull request's header

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

A teammate's pull request's header held five buttons of equal weight: a secondary Post and the four votes as one
segmented control (board V-PR, `DESIGN.md`). A vote there only opened the Post sheet with it picked, so the four buttons
were a shortcut into the same sheet, and they took more of the header than anything else on it. How many drafts Post
would send showed only in the status bar. Post's sheet listed the drafts but couldn't take one out or show where it was.

The proposal *PR review, IDE-grade* draws one **Finish review** button instead, with the drafts counted, and a sheet that
lists the drafts with Jump and Remove. Snuffish asked for its quick wins as issues on 2026-12-21, which moved this one into
the plan as step RX5 (issue 741).

## Decision

- **One primary split button.** The header ends in Finish review: its label, how many drafts it sends and its key chip,
  then a ▾ part with a menu of the four votes. The button opens the sheet with no vote picked; a vote from the ▾ opens
  it with that vote picked, as the vote buttons did. No vote is ever shown picked in the header.
- **⇧⌘↵, and ⌘↵ still.** The chip shows ⇧⌘↵, as the board draws it, which keeps ⌘↵ free to mean Post inside the sheet.
  ⌘↵ still opens it from the review too, so nobody's habit breaks.
- **The sheet lists every draft first.** Each comment, reply and resolve or won't fix shows with its file:line, then
  Jump (closes the sheet and shows the draft in Files) and Remove (drops it from the review, not only from this post).
  Then what goes, then the vote. The send button says what it posts ("Post 2 comments and vote").
- **Below 960px** the ▾ goes, as the votes did, and the votes wait in the sheet.

## Consequences

- The header has one strong action instead of five weak ones, and the count is where the action is.
- Picking a vote from the header is one click more (the ▾, then the vote).
- A draft can be checked, found and dropped from the sheet without closing it and hunting for its line.
- Two keys open the sheet. If ⌘↵ is ever wanted for something else in the review, it can go without changing the chip.
