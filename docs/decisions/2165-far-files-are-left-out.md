# 2165. A drawn file far from the view is left out of the browser's work

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

A file in a review stays drawn once it has been near the view. After going through a large review, each key took three to
four times as long, since the browser worked on every line drawn so far
([#2124](https://github.com/snuffish-labs/moonvane/issues/2124)).

The issue tried taking far files off the page again. That was as quick, but scrolling back drew them anew and dropped
frames, and a selection, an opened gap or a comment being written had to survive it.

## Decision

A drawn file stays drawn. While it is more than 3,000 px from the view it has `content-visibility: auto`, with its
measured height in its place (`src/renderer/review/FarFile.tsx`).

Only while it is far, which is what [decision 2141](2141-a-review-counts-how-far-off-lines-wrap.md) kept whole files out for:
`content-visibility` also cuts off what sticks out of an element, such as a menu.

## Consequences

- Nothing looks different, so there were no directions to pick from.
- The page keeps its lines, so memory isn't lower.
- What changes a far file's height without drawing the file again leaves the old height until it is near. Pictures did, so
  a file without lines is never left out.
