# Keyboard shortcuts

Every key Klådler's window answers to, from `shortcutGroups` in `src/renderer/keys.ts`, the same list the window's
`?` sheet shows. The sheet shows one group at a time, as a tab, and opens on the one for the view behind it; its
search finds keys in every group, and Tab and ⇧Tab in the search step through the tabs, as they do in the palette. Keys are written for the Mac; on Linux, Ctrl stands in for ⌘, and ⌥⌘J is Ctrl+Alt+J.
`:` and `?` work however your layout types them, Option included (Swerty on a Mac types its punctuation with ⌥).

The session view adds Visual Companion's own keys for the chat, the layout, screens and panes. They can be rebound,
so the `?` sheet lists them as you bound them, and they aren't repeated here. Single letters never act while you
type in a text field: the status bar's left end says INSERT then, and NORMAL when keys act. Picking a view puts focus
in it: the open card, the first or picked row, or the message box.

Space, where keys act, starts the leader, and the status bar says SPACE. After a pause (400 ms unless Settings › Vim
says otherwise) a panel opens at the foot of the view with the keys that can follow. The next key does what the panel
says, whether the panel has opened yet or not, and closes it; Esc, any other key, a click outside or switching to
another app only closes it. Space still toggles a focused checkbox, and in a text field it types a space. It no longer
presses a focused button or pages a view down: ↵ presses the button, and Page Down pages. While a sheet is open, and
inside a screen, where holding Space and dragging pans, Space is theirs.

F, where keys act, puts a short label on everything you can click in the window, or in the open sheet only, and the
status bar says HINTS. Type a label to click it; Backspace takes a letter back, and Esc or any other key closes them.
In the session view, Z maximizes the screen.

: opens the command line in the status bar, and the status bar says COMMAND. It lists the commands that match what
you type, best first, each with its ⌘ key. It matches as the palette does ([decision 0018](../decisions/0018-fuzzy-search.md)),
so `ny` finds `needs-you`. `session` and a session's name, or letters from it, goes to that session, and the rest are
the palette's commands (`settings`, `search`, `send-feedback`, `theme`, `messages` and so on). Tab completes, ↑ and ↓ pick, ↵ runs
and Esc closes; when nothing runs, the line says why. Typing picks the best match. The picked row stays in sight as ↑ and
↓ move past the rows that fit, and stays picked while sessions come and go under it.

Settings › Vim's **Change** on the Leader key, Command line and Hint key rows rebinds Space, : and F: press the new key,
or Esc to keep the old one. They are kept in your key map, `keys.json` in the [profile folder](profile.md), which
**Open** opens in your editor and **Reset to defaults** puts back. You can also edit it yourself ([decision 0022](../decisions/0022-key-map-file.md)):

```json
{ "leader": ",", "hints": "t", "command": ";" }
```

Each key is `Space` or one character. A key that the window, Needs you, Review or vc already uses is refused, and
the dialog says what holds it. The panel and the `?` sheet show the keys as bound. While focus is inside a screen,
only F, : and ? reach the window.

Settings › Vim changes these keys. With Vim keys off, Space, F, :, J/K, gg and G do nothing, and the mode chip goes;
the ⌘ keys, the arrows and Esc stay. Mode chip hides the chip alone. Leave a text field adds a second way out of a
field besides Esc: J then K, or J twice, typed within 300 ms (the J is taken back out of the text), or Ctrl-[. Show what comes next after sets the leader's pause: Off, 200 or 400 ms. Hint letters hands labels out from the home row
(A, S, D, F…) or from A to Z. Wrap at the ends sends J on a list's last row to its first, and K on its first to its
last; the arrows follow it too, and so do ↑ and ↓ in the command line. h and l between panes set to Always lets a bare
H or L focus the pane on the left or right, as Space H and Space L do, unless the view uses the key itself: in a
session, vc's L still shows or hides the Live pane.

`tests/keys-reference.test.ts` fails when this page and `shortcutGroups` disagree.

## Everywhere

| Keys | Does |
| --- | --- |
| ⌘K | Jump with the palette |
| ⌘N | Start a session |
| ⇧⌘N | Show home: what should Claude work on? |
| ⌘0 | Show Needs you |
| ⇧⌘P | Show pull requests |
| ⌘J | Go to the next card that waits |
| ⌥⌘J | Go to the next card that waits, from any app |
| ⌘Y | Show History |
| ⌘1–9 | Show session 1 to 9 |
| ⌘, | Open Settings |
| ? | Show keyboard shortcuts |
| ⇥ / ⇧⇥ | Step through the tabs, in the palette and the shortcuts sheet |
| Esc | Leave the text field |
| J / K | Move through the list: the sidebar, History, pull requests |
| gg / G | Go to the list's first or last row |
| Space | Show the keys that can follow, at the view's foot |
| F | Label what you can click; type a label to click it |
| : | Open the command line at the status bar |

## Needs you

| Keys | Does |
| --- | --- |
| ⌘↵ | Answer the open card: allow, trust and load, or send |
| ↵ | Deny, from the note |
| J / K | Open the next or previous card |
| S | Skip to the next card |
| 1–9 | Pick a question's option |
| ⇧R | Pick the recommended option |
| U | Undo the last answer while it waits to send |
| / | Go to the filters |

## Session

| Keys | Does |
| --- | --- |
| ⇧⌘R | Show the Review tab, or the session |
| ⌘R | Rename the session |
| ⌘D | Mark the session done, or not done |
| ⇧⌘A | Show the subagents |
| ⇧⌘H | Hand off to a new session |
| ⌘S | Save the handoff, in the handoff sheet |
| ⌘↵ | Start the next session, in the handoff sheet |
| ⌘. | Stop every running subagent, in the subagents panel |
| ⌘⌫ | Archive the session |
| ↵ | Send the message |
| ↑ ↓ | Step through messages you sent |

## Screen and changes

| Keys | Does |
| --- | --- |
| V | Mark the file viewed |
| ⌘↵ | Approve the changes |
| ⇧⌘↵ | Request changes |

## After Space

| Keys | Does |
| --- | --- |
| N | Needs you |
| J | Next card that waits |
| P | Pull requests |
| Y | History |
| O | Home |
| 1–9 | Session 1 to 9 |
| S | Start a session |
| R | Review or the session |
| A | Subagents |
| M | Message box |
| H | Focus the pane on the left |
| L | Focus the pane on the right |
| T | Light or dark |
| , | Settings |
| : | Command line |
| E | Earlier messages |
| F | Send feedback |
| ? | Every key |
