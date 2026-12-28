# NNNN. A card dropped on the sprint's board is sent at once

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

[Decision 0059](0059-devops-sends-only-from-a-sheet.md) says that every change to a work item goes through a sheet that
shows all of it. Snuffish asked to drag cards on the sprint's board, as in Azure DevOps. A sheet after each drop makes
dragging slower than M and a digit, and the drop itself already says which task goes where. Three ways were
[drawn](https://claude.ai/artifact/BfWyx1uY4j1W6xY2hmXnAR): the sheet as for every other change, a question on the card,
or sending at once with Undo. Snuffish picked the last one on 2026-12-28
([#2231](https://github.com/snuffish-labs/moonvane/issues/2231)).

## Decision

- **Your own drop is sent at once,** and ⌘Z or Undo sends the task back to the state and column it came from.
- **Only that.** M, Move, comments, edits and all that Claude suggests keep their sheet. A session still has no tool that
  reaches Azure DevOps.
- **The sheet asks first where Undo couldn't work:** when the team's process has no way back from the new state, and when
  Azure DevOps wants a field filled in.
- **Main reads the task before it sends,** and sends nothing when it is no longer in the state the board showed. The
  rest of 0059 holds: the change carries a revision, and one without an answer isn't sent again blindly.

## Consequences

- A slip of the mouse reaches Azure DevOps, and those who follow the task may be told. Undo is a second change, and both
  stay in the task's history. What a rule of the process set on the way, such as a closed date, is for that process to
  take back.
- Setting a column that shares its state with another carries no revision, since Azure DevOps takes none there.
- The board reads the process of each task type with the sprint, one request a type, so it can say where a card can go
  before it is dropped.
