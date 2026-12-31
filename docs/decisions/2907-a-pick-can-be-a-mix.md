# 2907. A pick can be a mix, and then goes round again

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

The user picks each design from three drawn directions ([1611](1611-snuffish-picks-from-three-directions.md)). That reads
as one round with one winner. Snuffish has several times answered with more than one instead: the server's command came
from A, B and C, drawn anew as D, E and F, and then from a mix of E and F
([#2857](https://github.com/snuffish-labs/moonvane/issues/2857)).

On 2026-12-31 Snuffish said it again of the server's page in Settings: "I like them all, make an mix/hybrid and draw new
directions." Then: "I want this 'behavior' to be a fundamental core thing in my workflow", and "I like this outcome since it
innovates".

## Decision

A pick is a loop. The user picks one direction, or names those they like, and gets three new ones that each combine those in
another way. That goes on until they pick one. The question says that a mix is an answer.

How agents read the rest:

- **A mix is a new idea.** Three directions that each hold all of the old ones side by side would be one idea.
- **The letters go on.** After A, B and C come D, E and F, so a letter means one direction for good.
- **A mix after a pick takes that pick back.** Nothing more is built on it until the new one.
- **Nobody starts a round but the user.** One pick still ends it, as before.

What we didn't pick: drawing mixes among the first three. The first round is for directions that differ, and the user hasn't
said yet what they like.

## Consequences

- A design can take several rounds, so other work fills the gap each time.
- The first three may be bolder, since a good part of one isn't lost when another wins.
