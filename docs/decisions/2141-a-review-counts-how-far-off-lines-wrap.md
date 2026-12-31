# 2141. A review counts how its far-off lines wrap, and lays none of them out

- **Status:** Accepted; that only the lines are left out, not the whole file, superseded by [2701](2701-a-review-opens-with-the-files-in-sight.md)
- **Date:** 2026-12-27

## Context

A review draws only the files near the view. The others kept a hidden row for each line, so that the scrollbar and jumps
were right, and the browser laid all of them out: about 2 seconds for each opening of Files with 128 files
([#2123](https://github.com/snuffish-labs/moonvane/issues/2123)).

Leaving them out means that something else has to say how tall they are. Three ways were
[drawn](https://claude.ai/artifact/BpsaPu9vV7fUFXmCvxYCDH): one row for each line, so the scrollbar moves as you read (A);
count how the lines wrap (B); or start as A and lay the files out in the background (C). Snuffish picked B on 2026-12-27.

## Decision

The hidden rows have `content-visibility: auto`, so the browser skips them until they come near, and
`contain-intrinsic-size` from a count of the rows their lines wrap to (`src/renderer/review/wrapped-rows.ts`). The count
follows the browser's rules for monospaced text: a word goes to the next row whole, one wider than a row breaks anywhere,
and a break may follow a hyphen.

Only the hidden rows have it, not the whole file, since it also cuts off what sticks out of an element.

## Consequences

- The count is a second copy of the browser's rules, and a simpler one. On 14,000 long lines of this repository it was
  right for more than 99%. A wrong one moves the scrollbar by a row when its file is drawn.
- Comments and threads add their height when their file is drawn, as before.
- `tests/visual/long-review.visual.test.ts` fails when the height before and after drawing differ by over 0.5%, so a new
  browser version that wraps in another way shows there.
