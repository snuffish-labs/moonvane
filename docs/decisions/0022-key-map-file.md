# 0022. The Vim keys are rebound in a keys.json in the profile, checked against every key that is already held

- **Status:** Accepted; extended by [1997](1997-any-shortcut-can-change.md), which replaces its point 3
- **Date:** 2026-12-16

## Context

[Decision 0016](0016-vim-style-keys.md) gave the window Space (the leader), F (hints) and : (the command line), and
left rebinding them for later. Settings › Vim (board *4 · Settings › Vim* on canvas page J, plan step K6e) asks for a
**Change** on each of the three keys and for **Your key map**, a file you can open and edit. It also asks that a key
already bound in the window or in vc is refused, with what holds it.

Several things already hold single keys where the Vim keys act:

- The window has J / K, gg / G, ?, and h and l.
- Needs you has S, U, /, ⇧R and 1–9.
- Review has V, [ and ].
- vc has Z, L, I, S, ⇧R and G G, G E and G S.

vc keeps its own rebindings in the page's `localStorage`. Klådler's settings are in `settings.json`, which the
Settings window writes on every change.

## Decision

1. **A file of its own.** The key map is `keys.json` in the profile, next to `settings.json`, with up to three
   entries: `leader`, `hints` and `command`. Each is `Space` or one character. A key the file leaves out keeps its
   default. A file of its own can be opened in an editor and reset without touching the rest of the settings, and it
   is where more rebindable keys can go later.
2. **Main reads it.** Main reads `keys.json` at launch and again whenever it is saved. It watches the profile folder
   rather than the file, so an editor that saves by renaming still counts. The window gets the map with Settings ›
   Vim's settings over `keys:vim`.
3. **Conflicts are checked where the file enters.** `readKeyMap` refuses a key that the window, Needs you, Review or
   vc already holds, or that another entry uses, and says what holds it. The list of held keys sits beside the
   check in `src/key-map.ts`, in lower case, since the window reads letters in either case. A file that can't be
   used is shown in a dialog, and the last map that worked holds until the file is fixed.
4. **The window shows the keys as bound.** The leader's panel, its name, and the `?` sheet's rows use the map.

## Consequences

- A key added to a view later must be added to the held list too, or the map could take it. `tests/key-map.test.ts`
  covers the list as it stands.
- vc passes only ?, : and F up from a screen's frame to the window. A rebound hint or command line key doesn't
  work while focus is inside a screen until vc learns the map.
- Settings › Vim's **Change**, **Open** and **Reset to defaults** write and open this file. Settings gives them no
  second copy.
