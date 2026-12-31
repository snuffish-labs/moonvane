# 2679. A launch makes a session's folder again by itself when nothing in it was lost

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

A clean-up hook of your own can remove every clean, pushed worktree as a session ends. Quitting MoonVane ends them all, so
each launch found the sessions of a coordinator stopped, and each needed its own press on **Start it again**
([#2676](https://github.com/snuffish-labs/moonvane/issues/2676)). [1817](1817-landing-commits-and-a-gone-folder-comes-back.md)
makes a folder again only on your press, since you may have removed it on purpose. Three ways were drawn, and Snuffish picked
*A · They come back by themselves*. The others were one button that starts them all, and a tick on each.

## Decision

- **A launch makes a session's worktree again from its branch and starts the session**, when MoonVane made that worktree and
  nothing in it was uncommitted. This goes for any session with such a worktree, also one that no coordinator started.
- **"Nothing uncommitted" is what MoonVane last read there, with nothing working there since:** no turn, no `! <cmd>` and
  nothing beside the turns, of any session in that folder. When it isn't known, the folder counts as one that may have held
  something.
- **It is made again on the branch it was on at that read,** which is kept with the open sessions, not on one guessed from
  the folder's name. A folder on no branch, or in the middle of a rebase, counts as not known.
- **Everything else still waits for your press**, as 1817 says: a folder with something uncommitted, a branch that is gone,
  and a folder that goes while MoonVane runs.
- **The session and its coordinator are told.** Claude hears that its commits are there and that installed packages aren't,
  not that work is lost. The coordinator hears that the session runs again, and the overview says "Its folder was made again".

## Consequences

- A worktree you removed on purpose comes back at the next launch, until you archive its session.
- A finished session comes back like the others, with a checkout of its own.
- A worktree that came back has no `node_modules`, so the first test run installs again.
- What you changed there yourself after the last read, with MoonVane in the background, isn't known of. The folder is gone
  either way, but then nothing says that something was lost.
- The first launch after this change still asks for each, since nothing was kept before it.
