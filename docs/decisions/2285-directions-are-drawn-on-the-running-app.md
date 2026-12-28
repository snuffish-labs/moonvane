# 2285. Design directions are drawn on the running app

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

The user picks each design from three drawn directions ([1611](1611-snuffish-picks-from-three-directions.md)).
`AGENTS.md` didn't say what to draw them from. A sketch drawn from code, without a look at the rendered page, gets sizes
and spacing wrong, and the user then picks from something the app can't look like. It happened to a page in another
project of Snuffish's. The tool that avoided it here was a script outside the repo, which a new session didn't find.

## Decision

When the view exists, each direction is drawn by changing the built app's page and taking a screenshot, and today's view
stands beside the three. A new view starts from the closest existing one.

`npm run draw` does this with the views `npm run compare` opens. It draws on the real page and takes each drawing back
before the next.

What we didn't pick:

- **Only the rule.** Each session would write its own script to open the app with example data.
- **Draw on a copy of the page.** It is simpler to throw away, but it has no selection, open menu or find marks.
- **Run the board's test once for each direction.** Nothing needs taking back, but it opens the view three times.

## Consequences

- A drawing needs a build first.
- Only a view with a board in `npm run compare` can be drawn on this way, and not those whose test compares on a page of
  its own.
- A part that doesn't exist yet can still be drawn wrong, but it stands in a page that is right.
