# 2410. Terminals run in a process of their own, and are yours alone

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

A session can run `! <command>`, but nothing that asks for input: `npm init`, `git add -p`, a sign-in
([#2373](https://github.com/snuffish-labs/moonvane/issues/2373)). That takes a terminal of the system's own, which Node
can't make without native code. MoonVane had no native module until now.

Snuffish picked where the terminal goes, *Under the conversation*, on 2026-12-29.

## Decision

- **`node-pty` 1.1.0,** Microsoft's, which VS Code uses. It goes by Node's stable native interface, so nothing is built
  for Electron itself.
- **The shells run in a `utilityProcess` of their own,** forked with the first terminal. A crash in native code ends the
  terminals, and neither a session nor main.
- **Only you open one and type in it.** Claude has its own Bash tool, which asks. A terminal it could type in would be a
  way past those questions. It reads what a terminal wrote only when you give it to it.
- **Your shell in the session's folder.** The window's page can choose neither, and MoonVane's own settings are kept from
  the shell. What the page can do with it is no more than `! <command>` already lets it.
- **They end with the session and with MoonVane,** as the windows of a terminal app do, without asking first.
- **A coordinator, a review and a cloud session have none,** as they have no running app.

What we didn't pick:

- **A repackaged `node-pty` with ready binaries for Linux.** `npm ci` would need no compiler there, but one person
  builds and publishes them, and a terminal is no place for code we can't trace.
- **`node-pty` in the session's own process.** A crash would take Claude's work with it.
- **`script` or Python for a terminal without a native module.** `script` can't follow the size of the window, and Python
  isn't on every computer.

## Consequences

- `npm ci` on Linux needs Python 3 and a C++ compiler. macOS gets a ready binary.
- The package grows by under half a megabyte. `electron-builder.yml` leaves out the other 63, and keeps the module
  outside the asar, where macOS can start its helper.
- The helper comes without its execute bit, so `npm run build` sets it, and the package's check starts a shell with it.
