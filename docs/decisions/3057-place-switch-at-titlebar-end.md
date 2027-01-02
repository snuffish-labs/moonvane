# 3057. The place switch sits at the title bar's right end across every view

- **Status:** Accepted; amends [2218](2218-one-place-for-the-whole-window.md) and
  [2500](2500-the-workspaces-fold-for-the-place.md)
- **Date:** 2027-01-02

## Context

[Decision 2218](2218-one-place-for-the-whole-window.md) placed the global place switch (⇧F) first in the title bar's
breadcrumb and hid it on views it did not narrow (sessions, Home, Library, Sprint, and open pull requests or work
items). In practice, sitting inside the breadcrumb crowded the view's path, and vanishing on non-list views felt
inconsistent once the pick was window-wide — especially after
[decision 2500](2500-the-workspaces-fold-for-the-place.md) made the sidebar's grouped workspaces fold for the pick even
while a session is open.

Snuffish picked direction *B · Title bar right end* from three directions drawn on the running app in Mocha on
2027-01-02: top of the sidebar (A, recommended), title bar right end (B), or status bar (C).

## Decision

- **Right end of the title bar.** The place switch sits in `.kd-titlebar-end`, beside Pipelines, `waiting` and the
  theme button, leaving the breadcrumb solely for where you are. Its dropdown menu opens aligned to its right edge.
- **Shown across every view outside zen mode.** Whenever more than one place exists (or the window is already narrowed
  to one), the switch and ⇧F stay available on every view — including sessions, Home, Library, Sprint, and open items
  or pull requests. Zen mode still hides it along with the rest of the window chrome.
- **No redundant *all projects* prefix.** While the switch is in the title bar, the breadcrumb continues to hide
  `all projects /`.

## Consequences

- The breadcrumb never shifts horizontally as you switch between list views and sessions.
- You can inspect or change the active place filter from any view without first navigating back to a list.
- On narrow windows the switch shares `.kd-titlebar-end` with Pipelines, `waiting` and the theme toggle.
