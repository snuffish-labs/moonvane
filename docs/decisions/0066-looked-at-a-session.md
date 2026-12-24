# 0066. You have looked at a session when the focused window showed it

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

Sessions work for hours while Snuffish is away. Back at the window, nothing said which sessions had moved or by how
much, so catching up meant opening each one. The row's count of what changed "since you looked" (plan AW3, board *3C*)
needs a rule for when you looked. MoonVane can't see what you read, only what its window showed.

## Decision

- **Shown in the focused window is looked at.** That is the session picked in the sidebar and the active tab of every
  other pane of its workspace, while MoonVane's main window has the focus.
- **Leaving moves the mark.** When you pick another session, go to another view or the window loses the focus, MoonVane
  keeps the session's folder as it is then. The row counts the lines added and removed from there, and the turns the
  session ended.
- **Three seconds or it didn't happen.** A session shown for less isn't looked at, so stepping through the rows with
  j and k leaves their counts alone.
- **The count stays while you look, and doesn't grow.** It is what you came for, and Review will show that diff. What
  the session does while you watch is seen, so it isn't counted. The count goes when you leave.
- **Review's Since I looked starts where the last count began.** Leaving moves the mark, but the scope moves only when
  a later count finds changes, so the diff doesn't empty while you read it and look at another window in between.
  Sending a review moves it too: you have read that diff.
- **The sidebar's head counts the rows that count.** "4 moved since 09:53" is the number of sessions whose rows carry
  a count, and the time the earliest of those counts began, so "since" holds for every one of them.
- **Before your first look, the count is from when the session appeared in the window:** its start, or the launch that
  brought it back.
- **The marks aren't saved.** After a restart every session counts from that launch.
- **When you last looked at a coordinator is saved** (plan CO6), by this same rule. What it decided without you has to
  wait for you over a quit, so Needs you counts its decisions from that time. Quitting while its conversation is shown is
  looking at it until then.

## Consequences

- A glance of three seconds clears the count, read or not. Opening Review isn't required, since the chat often says
  enough.
- The count is of the folder, as git sees it. Sessions that share a folder count each other's changes, each from its
  own mark, and what you change there yourself counts too.
- A read-only session and a folder outside git have no count. Lines in generated files don't count, as Review folds
  those away.
- The count is read when a session in the folder ends a turn, so it doesn't move while a turn runs.
- Keeping a folder writes a tree to its repository, as This turn in Review already does at each turn's start.
