# Keyboard shortcuts

Every key Klådler's window answers to, from `shortcutGroups` in `src/renderer/keys.ts`, the same list the window's
`?` sheet shows. Keys are written for the Mac; on Linux, Ctrl stands in for ⌘, and ⌥⌘J is Ctrl+Alt+J.

The session view adds Visual Companion's own keys for the chat, the layout, screens and panes. They can be rebound,
so the `?` sheet lists them as you bound them, and they aren't repeated here. Single letters never act while you
type in a text field: the status bar's left end says INSERT then, and NORMAL when keys act. Picking a view puts focus
in it: the open card, the first or picked row, or the message box.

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
| Esc | Leave the text field |
| J / K | Move through the list: the sidebar, History, pull requests |
| gg / G | Go to the list's first or last row |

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
| ⇧⌘A | Show the subagents |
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
