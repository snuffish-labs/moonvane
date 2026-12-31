# 2724. A chat shows with only the texts at its end laid out

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

The first click on a session of 150 turns that came back took about 0.3 seconds, and your next message in it 0.2
([#2671](https://github.com/snuffish-labs/moonvane/issues/2671)). [Decision 2600](2600-far-answers-are-left-out.md)
leaves out the texts far from the view, but only once each has been laid out and measured, which was most of that time.

## Decision

As a chat is drawn the first time, at its end, the texts over the last two of the window's heights are left out from
the start. A guess from their length stands in for their height (`leaveOutFirst` in `src/renderer/chat/far-replies.ts`).

- They are measured ten at a time while the browser has nothing to do, the lowest first. What you read stays in place.
- What is still a guess when you press, turn the wheel or use a scroll key is measured then, all at once. Measured
  under a scroll, each would stop it.
- A turn that folds has what is over the log's top taken out before it glides, so the browser needn't lay it out for
  each frame (`cutOver` in `src/renderer/chat/motion.ts`).

## Consequences

- Nothing looks different, so there were no directions to pick from.
- For about a second after a long chat shows, the size of the scrollbar's thumb is a guess.
- The first scroll in a long chat within that second waits for the measuring.
