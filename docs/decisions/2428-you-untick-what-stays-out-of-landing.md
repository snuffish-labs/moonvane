# 2428. You untick on Landing what stays out of a push

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Landing sent the work of all of a coordinator's sessions or of none. Snuffish had two that were ready and wanted a pull
request for one of them ([#2424](https://github.com/snuffish-labs/moonvane/issues/2424)). Some sessions never get one, such as
those that only make something to try. Until such a session was archived, MoonVane also kept saying that its work waits to
be pushed. Three ways were drawn, and Snuffish picked *A · Tick what goes*, with everything ticked from the start.

## Decision

- **Every session has a tick on Landing, and it is ticked until you untick it.** With nothing unticked, Landing does what it did.
- **An unticked session stays here until you tick it again,** also after a push and a restart. "Not now" and "never" are the
  same choice, so nothing asks which it is. It is kept in `left-out.json`, by the links of the coordinator and the session.
- **Nothing about it counts for the others.** It may still work, have files that aren't committed or conflict, and they go all the
  same. A session built on it waits, since its branch would send the first one's commits too
  ([1817](1817-landing-commits-and-a-gone-folder-comes-back.md)), and counts for the others no more than the first.
- **It no longer waits to go,** so the sidebar, the coordinator's turn and what MoonVane tells the coordinator leave it out of what
  is left to push. The coordinator sees that you left it out.
- **Only you choose.** The coordinator has no tool for it. The press sends what the page showed, and main checks that as before
  ([0088](0088-moonvane-pushes-on-your-press.md)).
- **Nothing is archived or deleted.** The session, its branch and its worktree stay as they are.

## Consequences

- A press can now leave work behind that is ready. The line over the button says how many stay.
- You can still ask the coordinator to push such a session by naming it, and that session's card still asks you first.
- A session whose branch was pushed before you unticked it stays on the remote. Only its pull request isn't opened.
