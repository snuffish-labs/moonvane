# 2308. Tokens that restarts counted again are put right, dollars aren't

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

Claude Code reports a session's totals after each turn, and goes on from the old ones when it resumes a session. MoonVane
took each new process to start at zero, so every restart added all that the session had cost before to its tokens, to the
spend per day and to the dollars a coordinator may cost in a day. With that fixed, the totals saved before are still too
high.

## Decision

- **A session's tokens are put right once,** at the first launch that finds `open-sessions.json` without `countedOnce`. They
  become what Claude Code itself counted, by the session's transcript, when that is less.
- **The dollars stay as they are.** `spend.json` has a total per day, without which session or restart it came from, and is
  gone within a week. A coordinator's dollars end at midnight.

## Consequences

- On the day of the update a coordinator can still reach its dollars too early. Raise them in Settings for that day.
- Claude Code's own count leaves out what a crash or a rewind lost, so a session put right can say slightly too little.
- The totals are read from an entry of the transcript that Claude Code doesn't document. Should its form change, the
  session says that what it cost may count twice.
