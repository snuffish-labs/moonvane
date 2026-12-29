# 2471. Performance shows a lane for each session and part

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

MoonVane keeps a reading every 30 seconds ([decision 2452](2452-moonvane-keeps-what-it-uses.md)), and nothing showed it.
Snuffish got three directions: a live list, a timeline, and a line at the sidebar's foot. They wanted all three in one,
got three drawings of that, and picked *A lane for each* on 2026-12-29
([#2446](https://github.com/snuffish-labs/moonvane/issues/2446)).

## Decision

- **One list, where each row has its own lane over the same time.** What was busy at one moment stands in one column, so
  a slow moment and its cause are seen together. The numbers are those at the line that goes through every lane.
- **The line at the sidebar's foot** has the total, and a card with the busiest when you point at it.
- **A step of a lane shows the most of its time, not the average.** A peak of half a minute would be gone from a day's
  lane otherwise. The note under the lanes says so.
- **A lane is as high as two cores.** Higher ones would make a session at 20 % look idle. What goes over is cut, and the
  number says how much it was.
- **The view reads the record in main and gets at most 160 steps.** Seven days are 20,000 lines, and the window would
  stand still over them, which is what the view is there to find.
- **O opens a row to its processes.** The drawing had Space, which is the key that starts MoonVane's key sequences.
- **No key of its own from anywhere.** You look here now and then, and the line at the foot is always in sight.

What we didn't pick:

- **The live list or the timeline alone.** The list says nothing of a moment ago; the timeline alone doesn't say whose the
  peak was.
- **A package for charts.** A lane is one SVG path, and the smallest package we know is larger than the view.

## Consequences

A row with little use looks flat, also when it is the only one. Whoever wants it closer reads its number.
