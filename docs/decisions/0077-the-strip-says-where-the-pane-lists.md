# 0077. The plan strip says where you are, and the Plan pane lists the phases

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

In a session that runs a plan's phase, the strip had the plan file and a chip per phase, and the Plan pane beside it had
the plan's title, the file again and a row per phase. The same phases stood twice, each time in a style of its own: ✓ and
an outline in the strip, rings and a filled row in the pane. Long phase names pushed chips out of the strip, and the
pane's header had Screens, which hid the pane, beside Review, which the title bar also has.

## Decision

- **Each fact has one place.** The strip has the plan's name and the phase this session is on. The pane has the file and
  every phase.
- **One mark for a phase,** the status ring, at one size in both. `--pick` marks this session's phase in both.
- **Every row has the same two lines:** the name, then how it stands, its tokens and its handoff.
- **The pane's header has the stage's actions,** Hide and Maximize, and nothing that is elsewhere in the window.

## Consequences

- With the pane hidden, the strip names only the phase under way; the others are one click away.
- The strip is as wide for twelve phases as its rings are, so it no longer cuts the plan off halfway.
- "Handoff not written yet" is gone: a phase without a handoff has no link, and Phase done offers to write one.
