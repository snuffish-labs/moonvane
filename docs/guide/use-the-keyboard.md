# Use the keyboard

Move through MoonVane without the mouse: open any view with Space, click anything with F and run commands with `:`.
These Vim-style keys are on by default ([decision 0016](../decisions/0016-vim-style-keys.md)); Settings › Vim turns
them off. Every key is listed in [Keyboard shortcuts](../reference/keys.md). Keys are written for the Mac; on Linux,
Ctrl stands in for ⌘.

## Know which mode the keys are in

The status bar's left end names the mode. **INSERT** means focus is in a text field, so keys type. **NORMAL** means
single keys act, and **VISUAL** that code is selected in a review: C comments on it, and Esc lets it go. Picking a view
puts focus in it: the open card, or the first or picked row. A session opens in NORMAL: press ⌘L, or Space then M, to
type in its message box. New session (⌘N) starts in its box.

- Press Esc to leave a text field. Settings › Vim's **Leave a text field** adds a second way out: J then K, J twice,
  or Ctrl-[.
- ⇧⌘J and ⇧⌘K show the session below or above in the sidebar, in either mode
- ⌥↑ and ⌥↓ move the workspace up or down, with the focus on its row in the sidebar
  ([Work in workspaces](work-in-workspaces.md#read-the-sidebar)).
- In normal mode, J and K move through a list, and gg and G go to its first and last row.

## Go back and forward

The side buttons of your mouse go back to where you were and forward again, as in a web browser. So do the two arrows in
the title bar, ⌃⌘← and ⌃⌘→ on a Mac, Alt+← and Alt+→ on Linux, and **Go back** and **Go forward** in ⌘K. An arrow is dim
when there is nowhere to go.

- A step is a place: a view, a session, its Review, an open pull request or work item, Settings. Moving in a list is none.
- What you wrote stays, and nothing is undone. Something that is gone, such as an archived session, is skipped.
- With the pointer over your own running app beside a session, the buttons go through that app's pages.
- Over the empty part of the title bar, which moves the window, the buttons do nothing.
- The steps are forgotten when MoonVane quits.

If your mouse's own software gives the side buttons another job, set them to Back and Forward there.

## Open a view with Space

![Space pressed over Needs you: the status bar says SPACE, and a panel at the foot lists the keys that can follow, grouped under Go to, Session, Window and More](images/leader.png#gh-dark-mode-only)
![Space pressed over Needs you: the status bar says SPACE, and a panel at the foot lists the keys that can follow, grouped under Go to, Session, Window and More](images/leader-latte.png#gh-light-mode-only)

1. Press Space. The status bar says SPACE.
2. Press the next key: N for Needs you, P for pull requests, D for Work, Y for History, 1–9 for a session, T for light or dark.
   If you pause, a panel at the foot of the view lists every key that can follow.
3. Press Esc to close the panel without doing anything.

Space W opens the pane keys, which shape a workspace: [Work in workspaces](work-in-workspaces.md) lists them. The next
key works before the panel shows, so once you know a key you never wait for it. While a sheet is open, or
focus is in a drawing Claude made with code, Space is theirs.

## Click with hints

![F pressed over Needs you: a short letter label on every button, row, chip and option, and HINTS in the status bar](images/hints.png#gh-dark-mode-only)
![F pressed over Needs you: a short letter label on every button, row, chip and option, and HINTS in the status bar](images/hints-latte.png#gh-light-mode-only)

1. Press F. Everything you can click gets a short label, and the status bar says HINTS.
2. Type a label to click that thing. Backspace takes a letter back; Esc closes the labels.

With a sheet open, only the sheet gets labels.

## Get help on a view

Needs you, History, Performance, Work, the pull requests, every Review and a session's chat explain themselves.

![Needs you with a ? on its title, filters, group and open card; the card's box says how to pick and send an answer, over Read more and Guide](images/help.png#gh-dark-mode-only)
![Needs you with a ? on its title, filters, group and open card; the card's box says how to pick and send an answer, over Read more and Guide](images/help-latte.png#gh-light-mode-only)

1. Press ⇧F1, or click **help** at the foot of the view. In a session's chat it is in the status bar. A ? stands on every part, and the status bar says HELP.
2. Read what the first part does. Press ⇥ for the next one and ⇧⇥ for the one before, or click a ?.
3. Press ↵ to read the guide's whole section there, or G to open it on the
   [docs site](https://snuffish-labs.github.io/moonvane/).
4. Press Esc to end it.

## Run a command

![The command line after typing :se: COMMAND in the status bar, and the matching commands above it, session, settings, setup, search and send-feedback, each with what it does and its key](images/command-line.png#gh-dark-mode-only)
![The command line after typing :se: COMMAND in the status bar, and the matching commands above it, session, settings, setup, search and send-feedback, each with what it does and its key](images/command-line-latte.png#gh-light-mode-only)

1. Press `:`. The command line opens in the status bar, which says COMMAND.
2. Type a few letters. They only need to come in order, so `ny` finds `needs-you`
   ([decision 0018](../decisions/0018-fuzzy-search.md)). The best match is picked.
3. Press ↵ to run it. Tab completes, ↑ and ↓ pick another, and Esc closes.

To go to a session, type `session` and its name, or letters from it. Each command shows its ⌘ key, for next time.

## Look up a key

![The Keyboard shortcuts sheet open on the Session tab: a search field for every scope, the tabs Everywhere, Needs you, PRs, Session, Coordinator, Surface, Review, Work and Space, and each key with what it does](images/shortcuts.png#gh-dark-mode-only)
![The Keyboard shortcuts sheet open on the Session tab: a search field for every scope, the tabs Everywhere, Needs you, PRs, Session, Coordinator, Surface, Review, Work and Space, and each key with what it does](images/shortcuts-latte.png#gh-light-mode-only)

Press `?`. The sheet opens on the tab for the view behind it. Type to search every tab at once; Tab and ⇧Tab step
through the tabs. **Keyboard settings** opens Settings › Keyboard.

In a teammate's pull request, the review's foot lists only the keys for what has the focus: a suggestion, the
cursor's line, or the walkthrough. It ends with `?`, whose **Review** tab (**PR only**) lists them all, with
the motions that move through the diffs: ]c to the next change, ]t to the next thread, ]f to the next file and the
others in [Review a teammate's pull request](review-a-teammates-pr.md). ⇧Z, or Space then Z, is zen mode: one
change at a time, which J and K step through, until you press it again or Esc. It works in a session's Review too.

## Change the keys

![Settings › Keyboard at its Session group: the list with the places keys work under Keyboard, and each shortcut with its key in a box, one of them changed with what it was and Reset](images/change-keys.png#gh-dark-mode-only)
![Settings › Keyboard at its Session group: the list with the places keys work under Keyboard, and each shortcut with its key in a box, one of them changed with what it was and Reset](images/change-keys-latte.png#gh-light-mode-only)

Most shortcuts can have another key.

1. Open Settings (⌘,) and pick **Keyboard**. The tabs of the `?` sheet stand under it in the list, and all their keys on
   the page. To find a shortcut, type its name or its key in **Search settings**.
2. Press the box with the shortcut's key. It says *Press the new key*.
3. Press the new key, or Esc to keep the old one.

The new key works at once, and the old one stops. Every button and the `?` sheet show it, and it is kept when you quit.

A key that another shortcut uses in the same place is refused. The row says which shortcut has it, with a link to that
one, and waits for another key. Two shortcuts can share a key when they never work at the same time, such as one in Needs
you and one in Work.

A key without a box is fixed, and most say why: ↵ always goes ahead, and J and K go together.

- To put one shortcut back, press **Reset** on its row, which also says what the key was.
- To put them all back, press **Reset all**. It doesn't ask first.

Your keys are kept in `keys.json` in the [profile folder](../reference/profile.md), and **Open keys.json** opens it in
your editor. When you save it with a mistake, MoonVane says what is wrong and keeps the keys that worked.
[*Rebinding*](../reference/keys.md#rebinding) lists the names to use:

```json
{ "leader": ",", "window.palette": "Mod+Shift+L" }
```

Settings › Vim has the boxes for Space, F and `:` too. The rest of it turns the Vim keys off, hides the mode chip, and sets the leader's pause, the hint letters,
whether lists wrap at their ends and whether H and L move between panes. Each is in the
[settings reference](../reference/settings.md#vim).
