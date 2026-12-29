# 2431. MoonVane writes its own desktop entry on Linux

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

A Linux dock finds a window's icon through a `.desktop` entry named after the window's app id. Neither `npm start` nor an
AppImage installs one, so GNOME showed MoonVane with its generic gear. On Wayland, GNOME takes no icon from the window
itself.

## Decision

At launch, MoonVane writes `~/.local/share/applications/moonvane.desktop` and a copy of its icon to
`~/.local/share/moonvane`. The app id is fixed by `desktopName` in `package.json`. The Dock icon setting shows on Linux
too, and picks the icon's look.

- **The entry starts the MoonVane that ran last**, from source or an AppImage. When that one is gone, starting another
  puts it right.
- **An entry you wrote stays.** MoonVane's own has an `X-MoonVane-Launcher=true` line, and it touches no entry without it.
- **The icon doesn't show the states** the Mac's does (waiting, done, working): a desktop reads all its entries again at
  each write.

What we didn't pick: a script or a step in the README to install the entry. It has to be run again for every checkout,
and until then the icon is missing without a word.

## Consequences

- MoonVane shows in the desktop's app list and can be pinned to the dock.
- Removing MoonVane leaves the entry and the icons, which you delete by hand.
