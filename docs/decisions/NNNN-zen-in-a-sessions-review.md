# NNNN. A session's Review has the zen mode of pull requests

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

Zen mode reads a teammate's pull request one change at a time ([2030](2030-zen-shows-one-change.md)), and Snuffish asked
for it in a session's Review too. Claude hasn't read a session's changes into chapters, the files can change while you
read, and the review ends in a message to Claude and not in a vote. Three directions were
[drawn](https://claude.ai/artifact/GhXFveTU73uXVwzNWzA4wH): the same as in pull requests, the changes in the order Claude
worked, and an answer to every change. Snuffish picked the first on 2026-12-27.

## Decision

- **Both reviews run the same zen mode**, from `src/renderer/review`. The keys are the same, and changing ⇧Z changes it
  in both.
- **The bars are grouped by file**, in the file list's order, as nothing else groups them.
- **A change that is gone gives its place to the next one.** After Revert, or when Claude has changed the file and you
  press R, you go on from where you were. With chapters, going between them lists other changes too, so there zen mode
  starts at the first file not viewed, as before.
- **The end page answers Claude.** Approve and Request changes stand there, and sending ends zen mode, since what it read
  is settled.
- **What stands over the review waits for the end** when it is about the verdict. Errors and Show the newest still show
  at once.

## Consequences

- A cloud session's review and your own pull request's have no zen mode yet, though they have the same shell.
- Like in a pull request, zen mode is kept per session while MoonVane runs, and a window under 960px has none.
