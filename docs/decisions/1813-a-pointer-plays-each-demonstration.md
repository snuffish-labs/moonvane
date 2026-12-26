# 1813. A pointer plays each demonstration

- **Status:** Accepted
- **Date:** 2026-12-26
- **Amends:** [1750. The Tour plays the app itself in a sealed frame](1750-the-tour-plays-the-app-in-a-sealed-frame.md) (point 6)

## Context

A demonstration plays the app itself in a frame ([decision 1750](1750-the-tour-plays-the-app-in-a-sealed-frame.md)). Its
steps were done in an instant and with nobody to be seen doing them, and you could click anywhere in the frame
meanwhile. Snuffish opened it and found it unclear that what they looked at was a demonstration.

## Decision

Snuffish picked *A · A pointer does it* from three animated directions on 2026-12-26
([#1748](https://github.com/snuffish-labs/moonvane/issues/1748)).

- A pointer larger than your own goes to each control and presses it. Keys show as keycaps while they are pressed, and
  text is typed letter by letter. They are the same keys and controls as before, at a pace you can follow.
- While it is shown, the example isn't yours. A press on it pauses it, also in the middle of a step, and asks: **Go on**,
  or **Try it yourself**. Only the second lets you into the example. This takes the place of point 6 of decision 1750,
  where a press or Tab was enough.
- With reduced motion nothing glides or fades: the pointer is in the next place at once.

Set aside: a light on one control at a time with the rest dimmed, which keeps the app dark most of the time, and a film
with a camera that moves in, which loses sight of where in the window you are.

## Consequences

- A step takes two to four seconds in place of an instant, so Next (→) does the rest of a step at once.
- To try something you press twice, where one press was enough.
- The tests play every demonstration with the same acts in the same order and no waiting between them.
