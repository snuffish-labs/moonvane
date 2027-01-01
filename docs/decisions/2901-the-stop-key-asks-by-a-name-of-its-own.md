# 2901. On Linux the stop key asks the desktop by a name of its own

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

On Wayland MoonVane asks the desktop's portal for Ctrl+Alt+. ([decision 2559](2559-linux-stop-key-through-the-portal.md)), and
Electron asks it for the key of the next waiting card. Both asked as `moonvane`. GNOME keeps one list of keys per app and
writes over it at each ask, so on Snuffish's PC, allowing the stop key removed Ctrl+Alt+J.

On that PC, GNOME 50's settings program for shortcuts also crashed at each of six asks for a key it had given before, in
three of them before it answered. Claude was refused, and told Snuffish to allow a key that was allowed already.

## Decision

- **The stop key asks as `moonvane-stop-key`,** with a desktop entry that no menu shows. MoonVane writes it just before it
  asks, since the portal refuses a name without an entry.
- **An ask whose answer was lost in that crash is made again,** at most five times. Cancel in GNOME's window gives the same
  answer as the crash, so MoonVane watches whether that program left the bus, and asks again only then.

What we didn't pick:

- **One ask for both keys.** The desktop would then hold the stop key all the time, and Snuffish picked a key that is held
  only while Claude uses an app. Electron's own ask would still remove it at each launch.
- **Keeping the stop key between turns,** so GNOME is asked less: for the same reason.

## Consequences

- GNOME asks about the stop key once more after this update.
- GNOME's settings list only apps that menus show, so the stop key isn't there. The guide has the command that takes it back.
- Tried on GNOME 50 in a container: both keys stay, Cancel is asked once, and the key is heard. The crash didn't happen
  there, so a program that quits stood in for GNOME's.
