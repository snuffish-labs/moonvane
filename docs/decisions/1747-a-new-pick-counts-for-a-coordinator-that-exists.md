# 1747. A new mode and model pick counts for a coordinator that exists

- **Status:** Accepted
- **Date:** 2026-12-25

## Context

New session has a mode and a model beside Coordinate. They were kept when a coordinator was started and dropped without a
word when the repository already had one ([#1526](https://github.com/snuffish-labs/moonvane/issues/1526)), while its next
proposal still said "as you picked". The user picked from three drawn directions
([decision 1614](1614-any-user-picks-the-design.md)).

## Decision

**What you pick with Coordinate counts from then on, also for a coordinator that exists.** The sessions it starts later
use it, those in its queue too, and a proposal that waits for you says so at once. Those that run keep theirs.

- With Coordinate picked, the mode and model show what the coordinator's sessions start with until you pick another, so a
  plain message never sets them back to the defaults.
- Once your pick differs, New session says under its buttons what the message changes (board `CO-pick`).

What the user didn't pick:

- **It keeps the first pick, and the two are off.** Starting sessions another way would take a new coordinator.
- **The proposal card has them, for each batch.** One more thing to look at each time.

## Consequences

- A message from New session can change a coordinator that is under way. What you write in its own chat never does.
- A message sent before the folder is read waits for that, since its coordinator's own mode and model come with it.
