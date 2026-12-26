# 1815. A pull request's Overview is laid out as a work item's page

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

The pages in MoonVane had grown apart. A work item's page has one row on top, the whole title, named parts and a rail. A
pull request's Overview had its title cut in the head, a second row for the tabs, a list of steps beside the one that was
open, and its details spread over the rail. Snuffish asked for "the same page structure as other views".

## Decision

- **The tabs stand in the head, on all four tabs,** beside the number. The title is in the window's bar, and whole at the
  top of Overview.
- **Overview is one long read.** Claude's summary, the description, the details and every step are named parts under each
  other. No list of steps: J and K go between them.
- **The rail holds what you do and how far you are:** the primary button, your review, the policies and the reviewers.

Snuffish picked this from three drawn directions
([#1809](https://github.com/snuffish-labs/moonvane/issues/1809)). What we didn't pick:

- **A: steps unfold in place,** the title under the tabs. A list of all the steps at a glance, but a step's place on the
  page moves as you go through them.
- **B: the title over the tabs** on all four, and the steps' list beside the open one. The title is always whole, but Files,
  Threads and Iterations lose about 80px of height, and one part breaks the shared structure.

## Consequences

- The page is longer, and the steps' titles are not in sight together on a laptop.
- Files, Threads and Iterations show the title in the window's bar only, and have a row more for their content.
