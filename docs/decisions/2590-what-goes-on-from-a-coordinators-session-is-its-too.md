# 2590. What goes on from a coordinator's session is the coordinator's too

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

A session a coordinator started can hand its work on: the next phase of a plan starts by itself, and Hand off starts a
fresh session in the same worktree. That session was one of the user's own. It had a row outside the coordinator, which
didn't hear of it, and it started without the rule that has a coordinator's session ask before it sends anything
([0090](0090-a-coordinators-session-asks-before-it-sends.md)). A plan is to run under a coordinator from its first phase to
its last ([#2576](https://github.com/snuffish-labs/moonvane/issues/2576)), so that no longer holds.

## Decision

- **A session started from a handoff in the worktree of a coordinator's session is that coordinator's.** The worktree
  decides, not the handoff's text or who pressed the button: it is where the coordinator's work is.
- **The two are one piece of work.** The last one takes the place among Sessions at a time, is in the overview, and says
  whether the work is done. The first one keeps the place in Landing's order, as both have one branch.
- **A session you start there yourself, without a handoff, stays yours.** It doesn't take the work over.
- **Phases are the exception.** A coordinator proposes them when the user asks or when the work is too big for one
  session. The phases are on its card to read and change, and nothing starts before Start.
- **A next phase MoonVane starts by itself runs in the mode and on the model picked for the coordinator's sessions.** One
  you start from the handoff sheet runs as the sheet says.
- **It wakes the coordinator only when there is something to decide or to tell:** the plan is done, waits for you or
  stopped. A phase that the next one follows by itself is told with whatever wakes it next, since a wake costs a turn.

## Consequences

- A place is free once the session at work is done, also when nobody marked the ones before it done.
- The coordinator can write to the next phase under your word, as to any session of its own.
- What Landing keeps of the work, such as that you left it out, is kept by the first session's link (`workLink`), so it
  holds also once that one is archived.
- An earlier session still shows, and counts, while a card or question of its own waits for you.
- One handed on before this change joins the coordinator at the next launch.
- A plan that has begun goes on when the 5-hour window or the day's dollars are used up, as a running session does: a
  plan is one piece of work, and stopping between two phases would leave it half done.
