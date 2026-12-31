# 2813. A tour starts before you pick it

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [1750. The Tour plays the app itself in a sealed frame](1750-the-tour-plays-the-app-in-a-sealed-frame.md) (what it costs)

## Context

A picked feature stood empty for 2 to 5 seconds. Its first step was played before the frame showed, and since
[decision 1813](1813-a-pointer-plays-each-demonstration.md) a step takes that long. With the frame shown as soon as the app in
it is drawn, about 0.3 seconds are left on Linux: a new process, the app's code and its first draw. Snuffish asked for it
to be instant.

## Decision

- While the Tour shows, one frame is loaded ahead: it has a process, the example's page and its data.
- When you point at a feature for 40 ms, go to it with the keyboard or press it, that frame starts on what its demonstration
  starts from. Once it is drawn, another is loaded behind it.
- Picking the feature moves the started frame to its page with `moveBefore`, which doesn't load it anew. No step is played
  before that.
- All of it ends when you leave the Tour.

Not chosen:

- **One example that changes from feature to feature.** It would have to undo all that a demonstration did, and what it missed
  would show in the next one.
- **Every feature of the open group started.** Up to 45 copies of the app.

## Consequences

- From the click to the picture: about 10 ms when you pointed at the feature 0.4 seconds before the press, about 30 at 0.2
  seconds, and about 180 for a press at once (Linux).
- The Tour takes about 110 MB more while you look at it, and about 280 MB more while you also point at another feature.
