# 2103. Design directions are drawn only in Mocha

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

The user picks each design from three drawn directions ([1611](1611-snuffish-picks-from-three-directions.md)).
`AGENTS.md` asked for each of them in both Mocha and Latte, so every question meant six drawings. On 2026-12-27 Snuffish
said that Mocha is enough.

## Decision

The three directions are drawn only in Mocha. The rest of 1611 stands.

What comes after the pick keeps both themes: the board of the picked direction, the mockup-vs-build side-by-side and the
screenshot tests. Snuffish asked only about the directions, and the app still ships in Latte.

## Consequences

- A question takes half the drawings, and there is less to look at before picking.
- A direction that works badly in Latte shows it only once its board is drawn, after the pick.
