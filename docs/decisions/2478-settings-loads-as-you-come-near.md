# 2478. Settings is one page, and what asks outside the window waits until you come near it

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Snuffish asked on 2026-12-29 for Settings to flow as one page you scroll
([#2476](https://github.com/snuffish-labs/moonvane/issues/2476)). Three of its sections ask something outside the window
as they are drawn: Accounts starts Claude Code to check its sign-in and reads Azure DevOps and GitHub, Servers and plugins
runs Claude Code's lists, and Phone looks for Tailscale. On one page, each time you open Settings would do all of that.
Snuffish decided that they load lazily.

Drawing all thirteen sections at once also takes time: Settings opened in 955 ms with them, against 204 ms with one, in
Chromium with the processor slowed four times.

## Decision

- **What asks outside the window waits until it is within 1500 px of what you see,** then stays until Settings closes,
  also while a search hides it. A click that goes far doesn't load what lies between. The section's name and its ordinary
  rows are there from the start, so the search finds it either way.
- **The rest is drawn right after Settings opens.** The first frame has the section you go to and the one under it; React
  draws the others in between frames. They are plain rows from settings the window already has.
- **The page holds the place it was sent to** until you scroll, click or press a key, since a section over it can still
  fill in. After that the browser keeps what you read still, as it does for any page.
- **The place is kept as a section and how far down it you were,** not as a distance from the page's top, which differs
  from one time to the next with what has loaded.

What we didn't pick:

- **Draw a section only while it is in sight.** The page's height would change as you scroll, Tab would skip
  what isn't drawn, and the rows are cheap once they stand there.
- **Load everything a moment after opening.** It asks Claude Code, Azure DevOps, GitHub and Tailscale each time, for
  sections you didn't come to see.

## Consequences

- A new section that asks something outside the window goes in `WhenNear` (`src/renderer/settings/SettingsView.tsx`).
- Where the browser has no `IntersectionObserver`, as in the unit tests, everything counts as near.
