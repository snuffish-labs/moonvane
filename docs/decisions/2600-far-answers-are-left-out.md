# 2600. Claude's texts far from the view are left out of the chat's layout

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

A turn of 150 steps took 0.5 to 0.7 seconds to show your next message, a quarter of a second to show again, and 6 to 7
seconds for its steps to arrive ([#2566](https://github.com/snuffish-labs/moonvane/issues/2566)). Nearly all of it was
the browser laying out every one of Claude's texts anew, each time the log changed and each time its session showed.

Drawing only the texts near the view would drop a selection, the find box's matches and a note being written on them.

## Decision

A text of Claude's stays drawn. While it is more than four of the log's heights from the view it has
`content-visibility: auto`, with its measured height in its place (`src/renderer/chat/far-replies.ts`), as a far file
in a review has ([decision 2165](2165-far-files-are-left-out.md)). Chromium lays such a text out again by itself at one
and a half heights of the window, which is taller than the log, so the mark goes well before that. At two of the log's
heights Chromium was often first, and what you read then moved
([#2625](https://github.com/snuffish-labs/moonvane/issues/2625)).

A log of another width lets go of every height at once. Whatever else changed a text's height, such as the density in
Settings, shows when the text comes near, and the log then scrolls by the difference, so what you read stays in place.

The log also follows its end at most twice in a frame, and not for each piece that comes.

## Consequences

- Nothing looks different, so there were no directions to pick from.
- The page keeps its elements, so memory isn't lower.
- Until a text whose height changed comes near, the scrollbar is off by the difference.
