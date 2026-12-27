# 2129. The window tells its parts what it holds by a property, not by a `:has()` rule

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

Moving around in the review of a large pull request froze the window for up to 4 seconds at each step
([#2120](https://github.com/snuffish-labs/moonvane/issues/2120)). Almost all of it came from rules such as
`.kd-window:has(> .kd-window-main > .kd-settings) > .kd-sidebar`, which hides the sidebar while Settings shows
([#2121](https://github.com/snuffish-labs/moonvane/issues/2121)).

Once Chromium has tried such a rule, it takes any change inside the window as one that may restyle something else in it.
MoonVane has other `:has()` rules that end in something general, such as `:last-child`, and Chromium keeps what they all
reach in one set. So each element added or removed restyled everything in the window until it was loaded again. In the
example with 14,500 elements, one added `div` took 98,000 restyles instead of 39.

## Decision

An element that holds a review, a chat or a stage has no `:has()` rule that styles something else inside it. Two ways
say the same:

- **A property on the element itself.** `.kd-window:has(…) { --sidebar-shown: none; }`, and the sidebar has
  `display: var(--sidebar-shown, flex)`. Chromium then checks only the element that has the rule.
- **An attribute from React**, where React already knows: `data-dragging` on the window, `data-beside` on a session.

`tests/renderer/window-has.test.ts` fails on such a rule, and lists the elements it holds for. Small elements, such as a
row in a list, may still use `:has()` as they like.

## Consequences

- `tests/visual/restyle.visual.test.ts` counts how many elements one change in a review restyles after Settings and the
  Tour were open. A count is the same on every machine, where a time isn't.
- Whoever hides one part of the window for another has to look for the property in two places.
- A new element that holds everything has to be added to the test's list by hand.
