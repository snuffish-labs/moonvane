# 2824. ⌘H shows History, and the Mac's Hide gives its key up

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

History opened with ⌘Y. It moves to ⌘H on a Mac and Ctrl+H elsewhere
([#2818](https://github.com/snuffish-labs/moonvane/issues/2818)), picked by the user on 2026-12-31 together with the
Library's key. On a Mac ⌘H is Hide MoonVane in the application menu, and a menu's key comes before the window's. The
key map therefore refused every key the menu has ([decision 0022](0022-key-map-file.md),
[decision 1997](1997-any-shortcut-can-change.md)). Asked which of the two gives way, the user picked that ⌘H shows
History on the Mac too. Set aside: the Mac keeps ⌘Y and only Linux changes; Ctrl+H on both computers.

## Decision

- **`window.history` is `Mod+H`.** ⌘Y is free, and nothing takes it here.
- **Hide MoonVane stays in the Mac's menu, without a key.** It is an item of MoonVane's own that hides the app, not
  Electron's `hide` role, which brings ⌘H with it. Hide others keeps ⌥⌘H.
- **⌘H is no longer a key of the menu to the key map,** so any shortcut can have it, on a Mac as elsewhere. This is the
  one place where a shortcut takes a key from the menu; every other key of the menu is still refused.
- **A key you chose for History stays.** `keys.json` has it by the shortcut's id, so nothing changes for that file.
- **A file that already gave Ctrl+H to another shortcut keeps working.** That shortcut keeps the key, and History is on
  ⌘Y, the key it had, or on the first free F key if the file gave that away too: the rule the key map has for a
  shortcut that came after a file was written.
- **The session's app pane hands ⌘H on to the window,** as it does other keys of the window. It kept the key back for
  the menu before, and still keeps ⌥⌘H back for Hide others.

## Consequences

- On a Mac nothing hides MoonVane from the keyboard any more, short of the menu. ⌘M still minimizes, and closing the
  window leaves the sessions running ([decision 0070](0070-closing-leaves-the-menu-bar.md)).
- Where text is typed, History's key acts as the other `Mod` and letter keys do. In a text field it opens History: such
  a key doesn't type. On Linux that takes Ctrl+H from someone whose desktop has Emacs keys in text fields, where it
  deletes a letter. In the terminal under a conversation on Linux, Ctrl with a letter belongs to the program there, so
  Ctrl+H stays its backspace and History opens from anywhere else.
- Pictures and boards drawn before this show ⌘Y at History until they are drawn again.
