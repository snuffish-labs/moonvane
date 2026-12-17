# Find anything

Get to a session, a card, a past conversation or a setting without the mouse. The palette finds what is open now;
History finds what ran before.

## Jump with the palette

1. Press ⌘K.
2. Type a few letters of what you want. The letters only need to come in order, so `startsess` and `new` both find
   Start a session ([decision 0018](../decisions/0018-fuzzy-search.md)). The best match comes first.
3. Press ↵ to open it.

The palette searches the cards in Needs you, the sessions, the screens and decisions, the commands and every row in
Settings. Tab and ⇧Tab step through the tabs above the results, one per group. Sessions list the one you saw last
first, so ⌘K then ↵ goes back to it.

## Run a command from the keyboard

With focus outside a text field, press `:` for the command line in the status bar. It matches the same way, so `ny`
finds Needs you. Type `session` and a session's name to go to it. Tab completes, ↵ runs, Esc closes.

Press Space for a panel of the keys that can follow it, such as Space N for Needs you or Space Y for History. Press F
to label everything you can click, then type a label to click it. `?` lists every key; so does
[Keyboard shortcuts](../reference/keys.md).

## Find a past session

![History: past sessions newest first with their project, age and screens, the filters above them, and the picked session on the right with how it started, its last messages, Reopen, Continue in a new session, Back to CLI and Archive](images/history.png#gh-dark-mode-only)
![History: past sessions newest first with their project, age and screens, the filters above them, and the picked session on the right with how it started, its last messages, Reopen, Continue in a new session, Back to CLI and Archive](images/history-latte.png#gh-light-mode-only)

1. Press ⌘Y for History.
2. Type to search titles, transcripts, handoffs and screens. Filter with **Sessions**, **Plans**, **Screens**,
   **Decisions** or **This project**; a filter shows once there is something under it.
3. Pick a row with J and K. The preview shows how the session started and how it ended.
4. Press **Reopen** (↵) to go on in the same conversation, or **Continue in a new session** (⌘↵) to start a new one
   from a copy of it. The old conversation stays as it was. **Back to CLI** copies the command that resumes the
   session in a terminal instead.

**Archive** hides a session from History, and **Archived** lists it again with **Restore**. Its Claude Code
conversation stays on disk either way.
