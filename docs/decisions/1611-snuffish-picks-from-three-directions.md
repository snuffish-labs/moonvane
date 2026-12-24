# 1611. Snuffish picks each design from three directions

- **Status:** Accepted; any user picks, not only Snuffish, since [1614](1614-any-user-picks-the-design.md)
- **Date:** 2026-12-24

## Context

`AGENTS.md` tells agents not to wait: for a choice, go with your own recommendation and say which you picked. That keeps
the plan moving while Snuffish is away, but it also covered how the app looks and behaves, so an agent could settle a
design alone and Snuffish would first see it built.

On 2026-12-24 Snuffish asked that all future work that may need a design decision always proposes three directions and
lets them pick. Mocka was picked from drawn directions the same way.

## Decision

A design decision is Snuffish's. When work may need one, the agent proposes three drawn directions with its
recommendation, and builds none of them until Snuffish has picked. Meanwhile it carries on with whatever doesn't depend
on the pick. [`AGENTS.md`](../../AGENTS.md#design-decisions-are-the-users) says what counts and how to ask.

Every other choice is still the agent's to make.

Snuffish asked for the three directions and the pick. Asking for drawings, limiting the rule to what the person using
the app sees and does, and carrying on meanwhile are how agents read that request.

What we didn't pick:

- **Build the recommendation and let Snuffish change it later.** Nothing waits, but the pick then comes after the work
  is done, and a different one means building it again.
- **Ask about every choice.** Code structure and tooling would then wait for hours too, for choices Snuffish hasn't
  asked to make.

## Consequences

- A step with an open design question waits for Snuffish, so the drawings are made early and other work fills the gap.
- Drawing three directions costs more than drawing one, also when the first would have been picked.
- A step whose approved board settles the design goes ahead as before.
