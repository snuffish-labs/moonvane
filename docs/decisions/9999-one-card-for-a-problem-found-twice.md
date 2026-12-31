# 9999. One card for a problem that the first read and a skill both found

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

Claude's first read and a team's review skill often find the same problem in a pull request, and each then had a card of its
own. On a real one, 4 of the skill's 8 findings were also among the first read's 16 suggestions, all of its *Should fix* ones
among them ([#2684](https://github.com/snuffish-labs/moonvane/issues/2684)).

## Decision

- **The skill's card stands for both**, and says that the first read found it too, with its words a click away. The first
  read's own card goes. Snuffish picked it from three directions on 2026-12-31.
- **Adding or discarding handles both.** Discarding the draft of a finding you added leaves both to handle again.
- **A finding is left until you answer it**, also when you added or discarded the first read's suggestion before: the skill
  may have shown what the first read only asked, and nothing it verified goes by unseen.
- **The suggestion you are on keeps its card until you go on**, since the two can turn out to be the same while you write.
- **Claude says which are the same problem.** The two name other lines and use other words, so neither the line nor the text
  tells. It is one short ask without tools, over what the two reviews wrote.
- **It is asked once both are there**, whichever came first, for a report and a first read of the same push. The answer is
  kept with the report, and asked for again only when the first read has more to say.
- **When the ask fails, both cards stay** and the log says why. It isn't tried again until MoonVane restarts.

The other choices were one card with both versions to choose from, and two cards tied together. To tell which are the same,
the skill's own Claude could say so as it hands its findings in, but the first read may come later, and the skill's session
would read the first read's words before it has said its own.

## Consequences

- Both cards show for the seconds the ask takes.
- Claude can be wrong. A pair it misses shows as two cards, as before. For one it shouldn't have made, the first read's words
  are still on the card.
- After you added a suggestion, the skill's card on the same problem still asks for an answer.
- The findings of two skills are not held against each other.
