# NNNN. On Linux a shared window shows only when it is surely the one Claude uses

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

On Wayland no program can see another's window. The desktop's portal can share one that you pick, but what MoonVane then gets
is a stream without a name: it doesn't say which window it is. Snuffish picked what Claude reads, in words, and with it a
live picture you share, "if its confident enough to show it"
([#2401](https://github.com/snuffish-labs/moonvane/issues/2401)). A picture of the wrong window beside "Claude clicks 7" would be
worse than none.

## Decision

- **MoonVane reads which window you picked where the desktop writes it down.** It asks for a share that may last. GNOME then
  notes the app's `.desktop` file and the window's title in the portal's permission store, under a token that MoonVane gets.
- **The picture shows when both are those of the window Claude uses,** as the accessibility service tells of it at that moment.
  It hides while Claude is in another of the app's windows. In every other case the words stay, and MoonVane says why.
- **The note is removed when the share ends,** so nothing lasts, and MoonVane asks each time.
- **GStreamer takes the pictures,** as a program of its own (`gst-launch-1.0`), at most five a second and only when the window
  changes.
- **The picture is for you alone.** Claude goes on by the words.

What we didn't pick:

- **Guessing from the picture,** by its size or by whether it changes when Claude clicks. Two windows can be as large, and a clock
  changes by itself.
- **Electron's own screen capture.** It asks the same portal, but keeps the token to itself, so the window stays unknown.
- **GNOME's internal screen cast service.** It records any window without asking you, which is what the portal is there to stop.

## Consequences

- It works on GNOME. Other desktops write the share down in ways of their own, which MoonVane doesn't read, so there the words
  stay. So they do when you turn *Remember this selection* off.
- An app that isn't started from a `.desktop` file has no name GNOME could write down, so it can't be shown live.
- Two windows of an app with the same title can't be told apart, so then the words stay too.
- When MoonVane is quit while you share, the note stays in the store. MoonVane never uses it again.
- Tried with GNOME 46 on Wayland in a container, with Calculator and Text Editor. GNOME 48 and 50 write the same, by their source.
