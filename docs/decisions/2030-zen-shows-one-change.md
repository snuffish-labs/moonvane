# 2030. Zen mode shows one change at a time

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

Zen mode ([0040](0040-review-motions.md)) hid the panels around a teammate's pull request and changed nothing about the
page. Snuffish said that it "only feels like a fullscreen of the code view". Three directions were
[drawn](https://claude.ai/artifact/JmocwFEXPWoQ4Q9qzyHUuQ): one change at a time, a chapter as a page, and your own eyes
before what Claude and others say. Snuffish picked the first on 2026-12-27.

## Decision

- **Zen mode shows one hunk**, in the order Files lists its files, and J and K step through them. A generated file is
  left out, and a file without hunks counts as one change.
- **Every file stays drawn and only hides.** A comment being written keeps its text, and the review's motions find what
  they go to. Before one lands, it sends `reveal` up from where it goes, and zen mode shows the change that holds it.
- **What no change holds is out of zen mode.** Going to an unchanged line or a generated file ends it, rather than show a
  page that isn't a change.
- **It belongs to Files.** ⇧Z on another tab goes there, and the other tabs look as they always do.
- The keys stay as 0040 has them: ⇧Z and Space z, and Esc leaves zen mode before the review.

## Consequences

- A big pull request keeps all its files in the page in zen mode, as it does out of it.
- What moves the review to a place has to go through `land`, `goToTop` or `landOn`, or call `reveal` itself. Otherwise it
  goes to something hidden.
- A narrow window (under 960px) still has no zen mode.
