# NNNN. Any user picks the design, not only Snuffish

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

[1611](1611-snuffish-picks-from-three-directions.md) lets Snuffish pick each design from three drawn directions. It
names only Snuffish, so an agent working for someone else could read it as not applying to them. Snuffish asked, in a
comment on that pull request, that it apply to any user.

## Decision

The user an agent is working for in its session picks the design, whoever that is. The rest of 1611 stands.

What we didn't pick: sending every pick to Snuffish, whoever asked for the work. The user in the session would then
wait for someone who isn't there.

## Consequences

- An agent working for someone else asks them, and builds what they pick.
- The step's issue says who picked, since it is no longer always the same person.
- Only the design rule changes. What waits for Snuffish as the repository's owner, such as its settings, still does.
