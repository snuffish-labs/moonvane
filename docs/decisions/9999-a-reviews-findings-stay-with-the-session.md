# 9999. A review's findings stay with the session that made the changes

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

A review skill can review what a session changed itself
([#2664](https://github.com/snuffish-labs/moonvane/issues/2664)). It runs in a session of its own, so its findings have to
reach the session that made the changes, which is where Snuffish picked to read them. A pull request's findings are kept in
a file of their own, by pull request ([decision 2603](2603-a-review-skill-hands-its-findings-in.md)).

## Decision

- **The findings are kept on the session they are about**, in `open-sessions.json`, as its review comments are. They come
  back after a restart and go when it is archived.
- **`hand_in_findings` names no pull request then.** The run's session knows which one it reviews, by that one's link. A
  session where you ask Claude for a review yourself hands in to itself.
- **The skill reads two git trees**, the folder as the session found it and as it was when the skill started. A plain
  `git diff` leaves out new files, and shows files you had yourself as removed.
- **What you tick goes to Claude as the comments of a review**, so Claude answers each and Review shows the answers. The
  same words written into the chat would get one answer for all.
- **A skill's next findings take the place of its last**, and what you sent or discarded is gone.

A file of its own for the findings would need rules for when a session goes, which the session's own record has.

## Consequences

- A run whose session is archived has nowhere to hand its findings in, and Claude is told to give them in its own chat.
- `open-sessions.json` grows with a review's words until you have sent or discarded them.
- The review skill used last is kept by the repository's folder, since a session's changes have no pull request to name it.
