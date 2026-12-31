# Work in workspaces

Keep sessions that belong together side by side. Each row of the sidebar's WORKSPACES is a workspace: one session
alone, a group of sessions as tabs in one pane, or a split of several panes
([decision 0026](../decisions/0026-workspaces.md)). Every session is in exactly one workspace, a new session gets a row
of its own at the end, and MoonVane keeps your workspaces across launches.

![A workspace of three panes: checkout-ui beside payment-api over webhooks, webhooks outlined as the focused pane, and the sidebar's row for it with its map of panes](images/workspace.png#gh-dark-mode-only)
![A workspace of three panes: checkout-ui beside payment-api over webhooks, webhooks outlined as the focused pane, and the sidebar's row for it with its map of panes](images/workspace-latte.png#gh-light-mode-only)

## Read the sidebar

- A workspace with one session is a session row: its name, what it is doing and its folder.
- A group leads with two stacked rings and says `group · 2`. A split leads with a small map of its panes and says
  `3 panes`. Both are named after the session they focus, with `+n` for the others.
- Hover over a group or split, or reach it with J and K, and its sessions slide out to the right. L steps into them,
  H or Esc back out, and ↵ or a click opens one.
- A coordinator's row has the sessions it started under it. ⌘1–9 counts them all as one row. The arrow on the row, or ←
  and → on it, folds them away and shows them again. Folded, the row still counts how they do and says when one needs
  you, and MoonVane remembers it the next time you start it.
  [Work with a coordinator](work-with-a-coordinator.md) says how to start one.
- A review skill's session stands under the session it reviews, and so does the one you
  [handed off to](hand-off-to-a-new-session.md). Each has one line, a step in from the one it came from. The arrow, ← and →
  fold them in the same way, and one that needs you still shows. Archive the session over them, and they have rows of
  their own.
- ⌘1–9 opens the session a row focuses.
- ⇧⌘J shows the session below and ⇧⌘K the one above. They stop at every session in the order you
  see: a coordinator, then each one under it unless you folded them, and those in a group or split one by one. They work from any view and
  while you write. From a view without a session, down goes to the
  first and up to the last.
- A [cloud session](run-work-in-the-cloud.md) has a row of its own before the workspaces. Once you
  [bring it home](run-work-in-the-cloud.md#bring-it-home) its row says **Brought home** and when, and the session that goes
  on with it here stands under it as **On this computer**, and moves with it. It can't be dragged.
- The button beside **WORKSPACES** opens the list's view. **Group by** › **Project** puts the rows under a heading for
  each repository, and those that share a branch under its name. A session on the default branch, or in a folder outside
  git, stands right under its project. Click a heading to fold it, or press ← and → on it. Pinned workspaces and those
  that need you stay over all projects. A review skill's session stands under the branch of the pull request it reviews,
  beside your review of it.
- Make headings of your own: right-click a row, pick **Move to group** › **New group…** and write a name. Drag other rows
  onto the group, or pick it under **Move to group**. A group can hold sessions of any repository, and stands over the
  projects. Drag a row off it, or pick **Take out of its group**, to have it back under its project.
- Right-click a group's heading to rename it, move it or remove it. Removing it closes nothing: its rows go back to
  where they would stand. Sessions in a group stay there also when nothing happened for a day.
- Pick a repository or project in the title bar (⇧F), and the projects elsewhere fold to their headings. Click one to
  open it. **Everywhere** brings your own folds back.
- **Sort**, in the same menu, puts the rows in **Your order**, or by **Recent activity**, the one where Claude last
  started or ended a turn first. ⌘1–9 follow the order you see. Rows keep still while you point at the list.
- **Show**, in the same menu, lists only the sessions that work, that have unsent changes or that need you. Those that
  need you and the one you have open are always listed. A coordinator's sessions are picked the same way, and its own row
  stays over them. Press **Only working ×** under the heading to have all back.
- Sessions where nothing happened for a day fold away under one line at the bottom, such as **4 idle for over a day**.
  Click it to see them. Those you pinned, those with unsent changes and the one you have open stay in the list. To keep
  them all there, turn off **Fold away idle for a day** in the same menu.
- **Clear sessions…**, last in the same menu, lists the sessions you can archive all at once. Finished ones and those you
  never used are ticked, and idle ones are for you to tick. Press ↵ to archive them. A session that works, needs you, is
  pinned or has unsent changes is never in the list. To clear only what one session started, right-click it and pick
  **Clear sessions…** there. History (⌘Y) can reopen them.
- Drag a row up or down to put it where you want it, or a project's heading to move all under it. The other rows make room, and Esc puts it back. A row moves among
  the pinned ones, among those that need you or among the rest, and when they are grouped, within its project. In **Recent activity**, a drop switches to **Your order**,
  starting from the order you see.
- Without the mouse: with the focus on a row, ⌥↑ and ⌥↓ move it one place. **Move up** and **Move down** in its
  right-click menu do the same.
- A workspace that needs you moves to the top, whatever the order. **Pin workspace**, in a row's right-click menu, keeps
  one above even those, so its ⌘ number stays the same. **Unpin workspace** puts it back.
- Right-click a session row, or focus it and press ⇧F10, for its menu: New session in this folder (⌥⌘N), Rename,
  Mark done, Hand off…, Run as phases…, Back to CLI, Lands on, Place in this workspace (beside, below or as a tab), Move to group, Pin workspace, Move up,
  Move down and Archive.
  The same menu opens on a session in a group's slide-out and on a pane's tab. It acts on the one you opened it on, not
  the session shown, and the shown session stays as it is.
- **Back to CLI** (⇧⌘E) copies the command that goes on with the session in a terminal, and archives it here so the two
  don't write to one conversation. History (⌘Y) can reopen it. While Claude, one of its subagents or a command it
  started is working, it asks first, as Archive does. While messages wait for Claude it does nothing and says so.
- **Archive** (⌘⌫) asks first while Claude, one of its subagents or a command it started is working: stop and archive now, archive when that
  is done, or keep the session. When nothing is working, it says when messages still wait for Claude. Archive again to drop them.
- Sessions that work in one repository, each in a worktree of its own, say when their work would collide: "Would
  conflict with Needs you groups · needs-you.ts" on both rows, with the other session's name and the first file.
  MoonVane asks git each time a session ends a turn or a branch moves, on the folders as they are, committed or not. The sessions
  aren't told, so which one gives way is yours to say. Only a coordinator hears it, for the sessions it started. Pick the line to see the
  file in Review, among all that session's side changed since the two parted. A row says the same when `main` has moved under it: "Would conflict with main since PR 214 ·
  README.md". That is `main` as you last fetched it, since MoonVane doesn't fetch on its own.
- Work that doesn't go into `main`, such as a fix for a release, is compared with another branch once you say so:
  right-click the row, then **Lands on**. Pick a branch, **Another branch…** for all of them, or **It isn’t merged
  anywhere**, which leaves only the lines about other sessions. MoonVane keeps it for the branch, also after a restart.
  It changes the line on the row alone: pushing and opening a pull request go where they did. The menu has no **Lands
  on** for a session on `main` itself, one that only reads, or a folder outside git.
- Two sessions of one name are told apart by a number: "Fix the build" and "Fix the build (2)". Rename one (⌘R) to drop it.
- A session whose turn has ended while a subagent goes on says so: "1 subagent works · 4m".
- When a command goes on in the background, such as the full tests, the row says which: "Run the full tests · 4m". Claude
  goes on by itself once it ends. A dev server runs until it is stopped, so then the row says "Idle · server runs".

## Share a folder between sessions

Sessions in one folder share its files and its branch. Their rows then name the branch, "shop-web @ main".

- When one of them switches the branch, the others' rows say "Was main until 2m ago", and a line over the message box says
  which session did it. MoonVane tells their Claude, so it asks you before it commits there.
- "Rebase under way" means that the folder is in the middle of a rebase. Finish it or abort it before you ask for more.
- [Review](review-changes.md) splits the changes by session.

To keep two sessions out of each other's way, give one [a worktree of its own](work-in-a-new-worktree.md).

## See a workspace

Pick any session in a workspace and the window shows all its panes. Each pane has a strip of tabs, one per session,
and the pane you are in has an accent outline. Only that pane's session takes your keys; a click in another pane moves
you there.

- Click a tab to show that session in its pane.
- Drag a divider between two panes to share the space differently, or focus it with Tab and move it with the arrow
  keys. A pane keeps between 15% and 85% of the space it shares. Double-click the divider to share it evenly.
- Drag the sidebar's edge the same way to give long names more room. A double-click puts it back.
- Drag it past its smallest width, or press ⇧⌘B, to fold the sidebar to a rail of icons on a small screen. ⇧⌘B again
  brings it back as wide as it was. In a window under 960px it is always a rail.
  Under each ring is a word of the session's name. Point at it, or reach it with J and K, to read the rest.
- **Maximize**, on a tab strip, lets that pane fill the workspace. **Restore**, or Esc, puts the panes back at the sizes
  they had. The hidden sessions go on meanwhile, and showing one of them restores the panes too.
- The button at the end of a tab strip moves the shown session out to a row of its own.

![The sidebar folded to a rail: icons, then a ring or a map of panes for each workspace with a word of its session's name under it, and a card beside the one pointed at with its name, key, state and folder](images/rail.png#gh-dark-mode-only)
![The sidebar folded to a rail: icons, then a ring or a map of panes for each workspace with a word of its session's name under it, and a card beside the one pointed at with its name, key, state and folder](images/rail-latte.png#gh-light-mode-only)

Below 960px wide the window shows only the session you picked.

## Shape a workspace by dragging

1. Drag a tab, a row with one session or a session from a group's slide-out.
2. Drop it on a pane. Near an edge, it splits the pane that way ("Split left", "Split right", "Split up", "Split
   down"). In the middle, it joins the pane as a tab ("Add as a tab").
3. Or, for a session that shares its workspace, drop it on **Drop here for its own row**, under the rows, to take it out.

A session that a coordinator started stays with it: you can split it beside its coordinator or the others there, but not
move it to another workspace or a row of its own. No other session goes in a coordinator's workspace, and a coordinator
goes in no other.

A drop on another row in the list doesn't join the two. To add a session to a workspace that isn't open, open that one
first.

A pane whose last session leaves closes, and its neighbour takes the room.

## Shape a workspace with keys

![Space then W pressed in a workspace: the panel at the foot of the view lists the pane keys under Focus, Move to the side, Split and Pane, and the status bar names Space W and the sidebar's V, S and T](images/pane-keys.png#gh-dark-mode-only)
![Space then W pressed in a workspace: the panel at the foot of the view lists the pane keys under Focus, Move to the side, Split and Pane, and the status bar names Space W and the sidebar's V, S and T](images/pane-keys-latte.png#gh-light-mode-only)

The pane keys follow Vim's window keys ([decision 0028](../decisions/0028-pane-keys.md)). They need Settings › Vim's
Vim keys, which are on by default.

1. Press Space, then W. The panel at the foot of the view lists the pane keys.
2. Press one:

| After Space W | Does |
| --- | --- |
| H, J, K, L | Focus the pane on the left, below, above or on the right |
| ⇧H, ⇧J, ⇧K, ⇧L | Move the shown session to that whole side of the workspace, in a pane of its own |
| M, then H, J, K or L | Move the shown session into the pane that way, as a tab |
| V, S | Split the pane's shown tab out to the right, or below |
| X | Move the shown session to a row of its own, unless a coordinator started it |
| = | Even out the sizes of the panes |
| Z | Maximize the pane, or restore it |
| F | Maximize what stands beside the chat: the stage, or the plan when no stage shows (also ⇧⌘S) |

In the sidebar, put focus on a session (with J and K, or L into a group's slide-out) and press V, S or T to place it
beside, below or as a tab of the pane you are in. A key that can't act says why in the status bar, such as "No pane
that way".

Every key is also in [Keyboard shortcuts](../reference/keys.md), and [Use the keyboard](use-the-keyboard.md) covers
the rest of the Vim-style keys.
