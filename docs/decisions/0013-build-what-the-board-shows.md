# 0013. The canvas wins on look; every UI PR shows mockup and build side by side

- **Status:** Accepted
- **Date:** 2026-12-16

## Context

On 2026-12-16 Snuffish ran `main` and found the window far from the redesign mockups: the title bar, the session
view's three columns and docked inspector, the New session sheet and most of Review's frame were missing or drawn
differently. Each step had shipped working behaviour and been ticked. Three things let that happen: the README said
it wins over the canvas, but it describes what a view does, not how it looks; the definition of done asked for a
comparison with the canvas but called it "a person's job"; and no PR showed the board next to the build, so nobody
saw the gap until the app was run.

## Decision

Snuffish picked all five changes (decision card, 2026-12-16):

1. Each UI PR attaches a mockup-vs-build side-by-side in Mocha and Latte at 1440×900, with the board's example data,
   and lists every remaining difference under *Follow-ups* (rule 13 in `AGENTS.md`).
2. The boards are rendered to PNG in the repository, and `npm run compare` shoots the build with the same data and
   writes the side-by-sides; CI uploads them with each PR (plan item MM7).
3. Every plan step that changes a view names its board, and is ticked only when the build matches it.
4. The canvas wins on how a view looks; the README wins on what it does.
5. `/design-review` runs on the side-by-side before auto-merge.

## Consequences

- A UI PR takes a little longer: the example data has to match the board's.
- Steps ticked before this date were checked for behaviour only; the *Match the mockups* items in M1 close the gaps.
- A deliberate departure from a board is fine, but it is written down (in the PR, then on the canvas or the README).
