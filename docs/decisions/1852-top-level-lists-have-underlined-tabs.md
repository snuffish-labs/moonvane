# 1852. Top-level lists have underlined tabs, as a review has

- **Status:** Accepted
- **Date:** 2026-12-26

## Context

On 2026-12-25 Snuffish picked a bordered segmented control for the filters over a top-level list (Pull requests, DevOps
and History), and underlined tabs inside what a list opens (D1 in
[#1730](https://github.com/snuffish-labs/moonvane/issues/1730)). Going from the pull request list into a review then
changed the tabs' look in the same place on the screen.

## Decision

Snuffish asked for the review's tabs in all three: "Make the same tab-layout, no border direction", for DevOps "this view
too?" and then "do it for history too".

- **Pull requests, DevOps and History have the review's tabs:** no edge, no fill, and an accent line under the picked one,
  on the head's bottom edge. One style draws them all. This replaces that part of D1.
- **The segmented control stays for choices inside a view,** such as List and Board in Sprint, and in Settings and dialogs.
- **Only the look changed.** The names, the counts and the keys are as they were.

## Consequences

- The tabs are wider than the segments were. History gives them a row of their own in a narrow head, and its search
  is narrower before that. In the narrowest windows the other two set their tabs closer together.
