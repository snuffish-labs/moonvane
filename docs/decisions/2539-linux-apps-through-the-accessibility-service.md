# 2539. MoonVane uses apps on Linux through the accessibility service, with code of its own

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

On the Mac a helper of our own sees and uses other apps ([decision 2451](2451-a-helper-of-our-own-uses-the-mac.md)). On
Linux we first meant to put someone's add-on, computer-use-linux 0.7.77, behind MoonVane's guard. We tried it on
2026-12-30 on Manjaro with GNOME 50 on Wayland. All that worked there went through the desktop's accessibility service
(AT-SPI): reading a window's parts, clicking and filling in, also behind other windows. Pictures, places in a window, the
pointer and keys didn't, without an extension in GNOME.

## Decision

- **MoonVane asks the accessibility service itself,** over D-Bus, with a small client of our own that only calls methods. No
  add-on, and no new dependency.
- **An app goes by its .desktop entry.** One in your home folder goes by the program it runs instead: anything that runs as
  you, Claude too, can write a file there that calls itself Calculator. A Flatpak in your home folder keeps its own id only when
  the system's flatpak runs it.
- **What Claude is told of is the app you allowed, by its process:** one MoonVane started, one that runs the entry's program, or,
  for an entry of the system's, one the desktop started as that app. When none of them fits, nothing is read. One that runs a
  program Claude may never use is never the app, whatever started it.
- **A field of one line in a GTK 4 app isn't told.** GTK 4 gives a password as plain text, and marks its field as any other.
  Claude hears that such a field holds something.
- **No setting of the desktop changes.** An app that MoonVane starts is told, for itself alone, to say what its window holds.
- **When Linux has no way to do a thing, Claude hears so.** It can't scroll, or press other keys than Enter, and a part has no
  place in its window.

What we didn't pick:

- **The add-on.** It has no limit for each app and no key that stops it, and all we would use of it is the accessibility service.
- **A GNOME extension of our own.** It would give places and pictures, on GNOME alone, and runs inside the desktop itself.
- **A D-Bus package from npm.** We call about 20 methods and offer nothing.

## Consequences

- Chromium, and so Electron, tells what its pages hold only when it is started with `--force-renderer-accessibility`, and lets
  no other program write in its fields. Claude can click there, not type.
- Claude can fill in a password field of a GTK 4 app, since nothing tells it apart. It never reads one.
- An app that runs on a shared runtime, such as a script in Python or an unpacked Electron app, counts as itself only when
  MoonVane or the desktop started it: the runtime's name says nothing of what it runs.
- Tried with GNOME's Calculator and Text Editor and a small Electron app. Not tried: Qt and KDE, Flatpak, LibreOffice.
