# 0028. The pane keys follow Vim's window keys, except where a session can be in only one place

- **Status:** Accepted
- **Date:** 2026-12-17

## Context

Plan step WS5 gives the workspaces of [decision 0026](0026-workspaces.md) keys: Space w and a key, as Vim's Ctrl-W
and a key, and v, s and t in the sidebar. The WORKSPACE canvas ([board *Workspace · A*](https://claude.ai/artifact/KxiXB4WQz1Cdm9H5TFCgGX))
draws a panel for them and says what each does. Vim's window keys are what people reach for, but a Vim window shows
a buffer that can show in any number of windows, and a Klådler session is in exactly one pane. Some keys can't mean
what they mean in Vim.

## Decision

- **h, j, k and l** focus the pane that way, as Ctrl-W h does: of the panes on that side that overlap the focused one
  along the other axis, the nearest, then the one that overlaps most.
- **H, J, K and L** move the shown session to that whole side of the layout, in a pane of its own, as Ctrl-W H does.
  It takes 35% of the layout, as the board draws it, rather than Vim's equal share, so the panes it leaves keep most
  of the room. Main does it as a move to `{ row, side }`.
- **v and s** split the focused pane's shown tab out to the right or below. In Vim they show the same buffer twice;
  here that can't be, so they work only from a pane with more than one tab, and say so otherwise.
- **x** moves the shown session to a row of its own, as the board says. In Vim, Ctrl-W x exchanges two windows; a
  key to take a session out of a layout is wanted more often, and it closes the pane when it was the pane's last tab.
- **m and a direction** move the session into the pane that way as a tab, and **=** evens the dividers, as Ctrl-W =.
- **v, s and t in the sidebar** place the session the focus is on beside, below or as a tab of the shown session's
  pane. On a row of several sessions they ask you to step in with l and pick one first.
- A key that can't act says why in the status bar ("No pane that way") instead of doing nothing.

## Consequences

- Space w and Space w m wait for one more key, so the leader takes a run of keys: its panel's head names the keys
  typed so far. After Space w, Shift matters (H is not h); for the first key after Space it still doesn't.
- With Settings › Vim's Vim keys off, Space w is off, and so are v, s and t in the sidebar, as j and k are.
