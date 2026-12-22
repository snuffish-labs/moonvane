# 0016. Vim-style keys: a normal mode, a Space leader, hints and a command line

- **Status:** Accepted; a session opens in normal mode instead of its message box since [0062](0062-sessions-open-in-normal-mode.md)
- **Date:** 2026-12-16

## Context

On 2026-12-16 Snuffish asked to move through Klådler with only the keyboard, more fluently, and
said they are a Neovim user. An audit of `main` found that every view has ⌘ keys, but moving around them is clumsy:

- Picking a view (⌘0, ⌘1–9, ⇧⌘P, ⌘Y) leaves focus on the page's body, so the view's own keys work only in Needs
  you, and reaching a row in History or Pull requests takes about eleven Tabs through the title bar and sidebar.
- The sidebar, History and the pull request list have no arrow or j/k movement. Needs you (J/K) and Review (J/K,
  [ ]) do.
- Nothing says whether a single key will act or be typed, and there is no key to leave a text field except vc's
  double Escape inside the session view.
- Anything without a key, such as a filter chip or a row's button, needs the mouse or a long Tab walk.

Dialogs already return focus to what opened them, and focus rings show on the window's own controls.

## Decision

Klådler gets a modal layer for a Vim hand, built on what is there rather than replacing it. Every ⌘ key stays.

1. **Normal mode** is wherever focus is not in a text field. The status bar's left end says NORMAL, INSERT
   (focus in a text field), SPACE, HINTS or COMMAND. Esc leaves a text field, and focus goes to the view.
2. **Focus goes where you go.** Picking a view puts focus in it: its open card, its first or picked row, or the
   session's message box.
3. **j/k, gg/G and ↵** move through the sidebar, History and the pull request list, as J/K already do in Needs you
   and Review.
4. **Space is the leader.** It opens a which-key panel at the foot of the view with the keys that can follow: go to
   a view, act on the session, move focus to the pane on the left or right (h, l), Settings, feedback and the rest.
   Space still toggles a focused checkbox or switch; ↵ presses a focused button.
5. **f shows hints**, a short label on everything that can be clicked in the window or the open sheet; typing a
   label clicks it. In the session view vc's F (maximize the screen) moves to Z, so f means the same everywhere.
6. **: opens a command line** at the status bar, with the palette's commands and sessions as completions.

The boards are on page *J · Keyboard flow* of the canvas. The plan's M2 *Keyboard flow* builds them in five PRs.

## Consequences

- Single keys stay out of text fields, as before. The new keys act only in normal mode.
- Space no longer presses a focused button; ↵ does. A screen reader user moving by Tab still has ↵, and Space on
  checkboxes and switches is unchanged.
- vc's F becomes Z for everyone. It can still be rebound in vc's sheet.
- Rebinding the new keys waits for Settings › Keyboard rebinding, which stays in the plan's Ideas.
