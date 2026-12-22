# 0057. Surfaces are drawn as tiles

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

Every element Claude puts on the stage had the same `--line` edge and the same weight, so a surface became boxes in
boxes. What Claude asked of you looked like the text around it, icons showed as their names, and a long table looked
like a long list. Snuffish asked for a new look for all of them, saw three directions on
[real surfaces](https://claude.ai/artifact/E6qBbMJW8jAt91kUWUKG9u) and chose *Tiles*. Tracking issue
[#1109](https://github.com/snuffish-labs/moonvane/issues/1109) holds the steps.

## Decision

- **A group is a tile.** Each group of content stands on one borderless tile, a step of tone above the stage. Tone and
  space separate groups; edges are left for what you can press or type in.
- **A tile never holds a tile.** What is nested loses its own ground. Code is the exception and sinks instead.
- **Peach means it needs you.** Open questions and approvals stand on the waiting colour, and nothing else does. What
  you chose or wrote stands on your colour, as in the chat ([decision 0046](0046-chat-in-two-sides.md)).
- **The renderer reads the content.** A path, a number, a status, a folder listing or a list of questions is drawn as
  what it is, without Claude asking for it. When the renderer isn't sure, it draws plain text.
- **Icons are drawn, never spelled.** They come from Lucide. A name we don't know becomes a neutral dot.
- **The DSL doesn't change for this.** Saved surfaces, templates and old sessions open in the new look. Ideas that need
  new syntax are steps of their own, after the look.
- **The approved page is the board.** No canvas board covers surface elements, so its renders are in
  `docs/design/boards/` as `TL-*`.

## Consequences

- `DESIGN.md` changes with the step that builds each part, so until the last step it describes surfaces as they are.
- Tiles need a radius between the 6px of a card and a pill, which `DESIGN.md` gets with the first step.
- Between the first and the last step a surface mixes new and old elements.
- Reading the content can guess wrong. Each reader needs tests for what looks alike but isn't.
