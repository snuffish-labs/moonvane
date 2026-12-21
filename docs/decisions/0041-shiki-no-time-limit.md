# 0041. Shiki colours every line in full, and leaves only very long lines plain

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

Shiki stops tokenizing a line after 500 ms by default (`tokenizeTimeLimit`) and leaves the rest of that line plain. The
JavaScript regex engine compiles a grammar's patterns the first time a line needs them, and that time counts against
the limit: the first C# line takes 60 to 100 ms on an idle machine. With 24 busy loops on 4 cores the same line took
up to 1,034 ms, and 2 of 6 runs came back with no colour at all (issue 852). How a line was coloured depended on how
busy the CPU was, in the app as in the tests.

## Decision

- **No time limit per line.** `colourLinesDirect` passes `tokenizeTimeLimit: 0`, so a line is coloured the same on a
  slow or busy machine as on a fast one.
- **Lines of 20,000 characters or more stay plain.** `tokenizeMaxLineLength: 20_000` takes over the time limit's other
  job: a minified bundle or a data line in a diff is not tokenized, and the lines after it still are. VS Code's editor
  uses the same length (`editor.maxTokenizationLineLength`).

## Consequences

- A line shorter than 20,000 characters that a grammar's patterns scan slowly now takes as long as it takes. It runs
  in the highlight worker ([decision 0032](0032-shiki-worker.md)), so the window stays responsive, but colouring the
  files queued behind it waits.
- Whether a long line is coloured depends on its length alone, which a test can check on any machine.
