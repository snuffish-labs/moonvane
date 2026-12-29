# 0046. The chat has two sides, yours and Claude's

- **Status:** Accepted
- **Date:** 2026-12-21
- **Superseded in part by:** [2390](2390-a-session-opens-at-its-end.md) (where coming back lands)

## Context

The chat was one column in which every message, tool call and card had the same weight. Snuffish runs several long
sessions and comes back after minutes or hours; finding what was asked, what came of it and whether Claude waits took
reading. Snuffish asked for a new design rather than a polish, chose *Two sides* out of three directions, and approved
the [canvas](https://claude.ai/artifact/2DCvcgvXvZVLH5dwLZvrEW). Tracking issue
[#935](https://github.com/snuffish-labs/moonvane/issues/935) holds the steps.

## Decision

- **The colour says whose it is.** Your words, the message box and what waits on you stand on your colour,
  `--pick-surface`. Everything else is Claude's. The mono "You" and "Claude" labels go; screen readers still hear them.
- **The chat is a list of turns.** Your words and how the turn went stand on the left, what Claude did on the right.
  Under 540px of chat your side moves on top.
- **A turn says its result first.** The first paragraph of the last reply, when it is at most 100 characters, becomes
  the turn's title. Claude isn't told to write one, so a longer one stays text.
- **Tool calls become a receipt:** what Claude changed, ran, asked and read, with results. Every step in order is one
  click away.
- **What waits on you stands in a band over the message box**, not at the end of the log, so it is in view wherever you
  have scrolled. Needs you keeps its cards.
- **Older turns fold to one row** when you send the next message, and coming back lands at the start of the newest
  turn, not at its end.
- **Something may move when you or Claude did something.** Nothing moves while Claude waits for you, and with reduced
  motion nothing moves at all.

## Consequences

- `DESIGN.md`'s rules for the chat change with the step that builds each part, so until the last step it describes the
  chat as it is, not as it is drawn.
- The app has to keep when a turn started and how it ended, which it doesn't today.
- `--accent` text doesn't reach 4.5:1 on `--pick-surface` in Latte, so links on your side are `--fg` and underlined.
- A question's options have no number chips in the chat, since 1 to 9 pick one only in Needs you.
