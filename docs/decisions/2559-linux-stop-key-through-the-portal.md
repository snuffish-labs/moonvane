# 2559. On Wayland MoonVane asks the desktop's portal for the stop key itself

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

One key stops Claude from any program while it uses another app
([decision 2405](2405-you-allow-each-app-claude-uses.md)), and without that key Claude does nothing. ⌃⌥⎋ is taken on Linux:
GNOME moves between its panels with Ctrl+Alt+Esc. On Wayland no program can take a key. It asks the desktop's portal, which
asks you the first time.

Electron's `globalShortcut` asks that portal too, but its `register` says yes before the desktop has answered. If GNOME
refuses, or you say no, MoonVane would let Claude go on with a key that does nothing.

## Decision

- **The key on Linux is Ctrl+Alt+.** Snuffish picked it on 2026-12-30.
- **On Wayland MoonVane asks the portal itself,** with the D-Bus client it has for the accessibility service
  ([decision 2539](2539-linux-apps-through-the-accessibility-service.md)). Claude waits until the desktop has given the key.
- **Claude is stopped when the key is lost:** when you take it away in the desktop's settings, or the portal goes.
- **On X11 Electron holds the key,** as on a Mac: there `register` tells the truth.

What we didn't pick:

- **Electron's `globalShortcut` on Wayland, checked afterwards.** The portal tells what it gave only to the connection that
  asked, and that one is Electron's.
- **Going on without the key when the desktop has no portal for it.** Stop in MoonVane would still work, but only once you
  have found MoonVane's window.

## Consequences

- GNOME asks once whether MoonVane may have the key, and remembers the answer. You can give it another key there; MoonVane's
  own chip still says Ctrl+Alt+.
- On Wayland it needs GNOME 48 or later, KDE Plasma, or another desktop whose portal has global shortcuts. Elsewhere Claude
  can't use apps, and says why.
- GNOME doesn't tell the portal when another program already holds the same key, so MoonVane can't either.
- Tried with the real portal (xdg-desktop-portal 1.18) and a desktop played by a script. Not tried: GNOME's own window that
  asks, and KDE.
