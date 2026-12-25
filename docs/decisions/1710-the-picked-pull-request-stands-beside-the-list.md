# 1710. The picked pull request stands beside the list

- **Status:** Accepted
- **Date:** 2026-12-25

## Context

[Decision 0060](0060-pull-requests-by-whats-next.md) said that a pull request opens where it stands, and that only a very
wide window shows it beside the list. In use the open row was as tall as its narrow column of facts, so large parts of it
stood empty, and it pushed the other rows down. Snuffish found the view messy and hard to follow, saw
[three directions](https://claude.ai/artifact/WLbqvRn8KNdRwp6iE7uHNg) and picked the first, *List and panel*, on
2026-12-25. Tracking issue [#1704](https://github.com/snuffish-labs/moonvane/issues/1704) holds the steps.

## Decision

- **A panel beside the list shows the picked pull request**, from a view of 1040px, as in DevOps. The rows keep their
  places while you move through them.
- **It reads from the top down:** what it does, why it is yours or what is in the way, the buttons, what to read, and
  the task and the branch. Every vote is in one sentence, and a check that needn't pass is counted, not named.
- **One click picks a row.** A double click, ↵ or the panel's button opens the review, so looking at a pull request
  never leaves the list.
- **A row is one line:** who wrote it, its title, why it stands there and how long it takes. The build, the votes, the
  comments, the age and the button for the next step left the rows for the panel, and S and M act on the picked one.
- **In a narrower view the picked one opens under its row**, with the same words in the same order.
- The groups, their order, the reasons and the keys stay as 0060 has them.

## Consequences

- What a vote or an optional check is called takes a hover to see.
- Without the panel, what to read and in which order shows in the review only.
- We turned down one card in the list, which still moves the rows, and two lists side by side, which split what is one
  order.
