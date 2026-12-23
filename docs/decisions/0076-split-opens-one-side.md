# 0076. Split is one field that opens one side at a time

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

The lines of a review are one read-only text field that the browser's own cursor moves in
([decision 0072](0072-a-read-only-field-for-code.md)). In Split the cursor belongs to one side, and a selection must
never take in the other ([#1362](https://github.com/snuffish-labs/moonvane/issues/1362)). The two sides run through each
other in the page: a line of the old side, the line beside it, then the comments under both. That order is what keeps a
wrapped line as tall as the one beside it, and puts a comment under the pair of lines it is on.

| Way | What it means |
| --- | --- |
| One field, with the side the cursor isn't in marked `contenteditable="false"` | The page stays as it is. Chromium passes by the closed side's lines as it passes by a comment |
| Two fields, one per side | Each side's lines stand together in the page. Rows are put side by side by number, comments belong to neither field, and what follows the page's order (the motions, ⇥, the marks on commented code) is written again for Split |
| No cursor in Split, as before | Two ways to select and comment, by the view |

## Decision

- **The file's lines stay one field**, with one side open in it. The closed side's lines aren't editable, can't be
  selected and are hidden from screen readers, so to them it is a field with that side's lines alone, named *Old lines of*
  or *New lines of* the file. The new side is open first.
- **A press in a line opens its side.** So do ⇥ from the old side and ⇧⇥ from the new one, at the line beside the
  cursor's, as if each were a field of its own. The motions stay on the open side where it has a line to go to.
- **A selection dragged over the other side goes on along its own.** Chromium would leave it where the pointer crossed
  over, so `dragAcross` moves its end to the line beside the pointer.
- **An unchanged line takes its comment on the new side**, whichever side the cursor is on, as Azure DevOps and the draft
  have it.

## Consequences

- The + that Split had as a button on each line is drawn, as in the unified view, and ⇧↑ and ⇧↓ from it are gone: the
  cursor selects instead.
- React doesn't know which side is open. `useCodeField` marks the lines again after each draw.
