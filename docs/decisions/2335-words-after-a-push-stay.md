# 2335. What you type after a push stays, though MoonVane sees the push later

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

A coordinator's words end once none of its sessions is open
([0078](0078-a-coordinator-acts-only-under-your-word.md)), and one that Claude finished is open until its commits are pushed
([0084](0084-the-order-to-land-in-comes-from-git.md)). MoonVane reads the folders every 10 seconds while it
is in front, so it sees a push later than it was made. When it did, it ended everything typed until then.

So a "merge it" typed right after a push from a terminal was gone before the coordinator could pass it on. In tries with a
real Claude this hit 5 of 15 runs.

## Decision

- **The end is put where the work may have ended, not where MoonVane saw it.** For a session Claude finished that is the last
  time its folder was read with something not committed or not pushed, or its done mark when that is later. What you typed
  after that stays, and so do the words from it. A read counts from when it began, and one that failed doesn't count.
- **Your own done mark, and a session you archive, end what you typed until then,** as before, also when another session is
  still open and its push is seen later.

## Consequences

- Something typed shortly before the push can stay too, since MoonVane can't tell which side of it that was on. It goes with
  the next work that ends. It gives no more leave than it had: a session that is done takes only what you typed after its
  done mark, and a push or a merge still shows its card.
- Behind other windows the folders are read less often, so more of what you typed before the push can stay.
