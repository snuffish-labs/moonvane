# 2451. A helper of our own sees and uses apps on the Mac

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

To see and use another app, a program needs two of macOS's permissions: Accessibility and Screen Recording. They cover
every app on the Mac, so whoever holds them has to be small and answer only MoonVane. MoonVane is signed ad hoc
([decision 0003](0003-tech-stack.md)), so macOS sees each new build as another program.

## Decision

- **A small app in MoonVane's bundle holds the permissions:** MoonVane App Control, in Swift (`native/app-control`).
  MoonVane starts it with `open`, so macOS ties the permissions to it and not to MoonVane.
- **It keeps its own signature.** macOS ties the permissions to exactly this build of it, so it asks again only when the
  helper itself has changed, not with each build of MoonVane.
- **It answers only the program it is packed in.** It asks the system who is at the other end of the socket, and quits
  unless that is the app around it, with a valid signature.
- **It works on one app at a time, in that app alone.** It reads the front window's parts, takes a picture of that window
  and sends clicks and keys to that app, also while another window covers it. It leaves out the Apple menu, and it neither
  tells nor fills in a password field.
- **A part is used by its look, its number and its name.** When the name has changed since Claude looked, nothing is done.
- **When it can't tell, it doesn't.** It presses no key when the app doesn't say where keys go, fills no field that holds
  more than Claude was told, and says so when a click may or may not have been done.

What we didn't pick:

- **Giving MoonVane the permissions.** macOS would ask again after each new build, and all of MoonVane would hold them.
- **A signature by name only.** The permissions would stay, but any program that takes the name could have them.
- **An add-on someone else wrote.** The ones we read had no limit for each app, or approved every app by themselves.

## Consequences

- It needs macOS 14 and MoonVane as a packaged app.
- **Without a certificate, another program on the Mac can borrow the permissions.** One that already runs as you can pack a
  copy of the helper into itself: macOS knows the helper by its exact contents, and an ad hoc signature says nothing of
  who made the app around it. Signing both with one certificate, from Apple or made on the Mac, would close that: the
  helper could then ask for the same certificate on MoonVane.
- An app that says nothing to a screen reader, such as many games, can be seen and typed in but not clicked.
