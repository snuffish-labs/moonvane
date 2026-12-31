# 2701. A review opens with the files in sight, and leaves the others out whole

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

A review of 40 files took about 0.9 seconds until its first file showed. The browser laid out the header, the hunk heads
and the gaps of every file, and three things had it style all of their lines once more: a file's lines waited a frame
for the browser to say which files are near, the overview ruler measured the page after each draw, and a change of one
custom property at the top was inherited by every line ([#2670](https://github.com/snuffish-labs/moonvane/issues/2670)).

[Decision 2141](2141-a-review-counts-how-far-off-lines-wrap.md) left out only the lines, since `content-visibility` also
cuts off what sticks out of an element, such as a menu.

## Decision

- The files in sight as the review opens are drawn with it, by a count of their lines and the window's height.
- A file that hasn't been near the view yet is left out whole, header too (`useLaterFile` in
  `src/renderer/review/LaterRows.tsx`). Its height is counted from the tokens its parts take their heights from. Nothing
  sticks out of a file nobody has been near, and it is laid out as any other once it is.
- Its hunks are added right after the review shows.
- The ruler measures when the browser has laid the page out, before it paints.
- A custom property that changes above many lines, and that few elements read, is registered with `inherits: false`:
  `--files-width`, `--rail-width`, and `--hold-delay`, which ui-sdk sets on what has a right-click menu.

## Consequences

- Nothing looks different, so there were no directions to pick from.
- A change to the height of a file's header, a hunk's head or a gap needs the same change in `useLaterFile`.
  `tests/visual/long-review.visual.test.ts` fails when the counted height is off by a pixel.
- An element that reads a property with `inherits: false` and doesn't set it has to say `inherit` for it, and so does
  each element between it and the one that sets it.
