# 2336. A new profile opens on a guided start

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

On a new computer there is no Claude token, no GitHub and no Azure DevOps, and MoonVane opened on home as if there were.
Snuffish asked for a welcome that helps a new user set it all up, and picked *A guided start* from three drawn directions
([#2329](https://github.com/snuffish-labs/moonvane/issues/2329)): one step at a time over the whole window.

## Decision

- **New means an unused profile.** Without `setup.json`, a profile that holds settings, sessions or a sign-in was used
  before, and its user never sees the welcome. The answer is written at the first launch, before anything else is, so
  quitting halfway brings the welcome back.
- **Steps keep no progress of their own.** Each asks the sign-in itself, so what works already is passed over.
- **MoonVane installs nothing.** It shows the command with Copy.
- **The page names a tool, never a command.** Open in Terminal sends `claude`, `gh` or `az`, and main has what each runs.
  The user pastes the Claude token, since reading it from the terminal would put it in more places.
- **The window's own buttons stay in reach.** On Linux they are in the page, so a modal dialog would leave a new user with
  no way to close the window. The rest of the window is made inert instead.

What we didn't pick:

- **Ask who has no Claude token.** Someone who signed out on purpose would get the welcome again.
- **Run the sign-ins inside MoonVane.** They need a terminal to answer in, and each tool changes how it asks.

## Consequences

- A user who removes the whole profile is new again.
- The terminals on Linux are a short list. With none of them, the step says to copy the command.
