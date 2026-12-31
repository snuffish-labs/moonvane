# NNNN. A server gets one file with its own Node

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

`moonvane --remote-control` runs on a server without a window ([2869](2869-sessions-on-your-own-server.md)). The AppImage
can't bring it there: it holds Electron, which needs a desktop's libraries, and its `runAsNode` is off, so it can't stand in
for Node either.

## Decision

- **One `tar.gz` for Linux on x64,** made by `scripts/server-package.mjs` and checked in every Package run. It has a folder
  with the command, core and its packages, and Claude Code, and it is about 215 MB.
- **Node is in it.** The service needs a Node that is there after each update of the server and that MoonVane was tested
  with. It is about 45 MB of the file.
- **Its sessions run the Claude Code in it,** the one core was tested with, unless `MOONVANE_CLAUDE` names another. On your
  computer they run your own.
- **The command is bundled to one file.** It takes a few functions from main, whose imports would bring much of the app.
- **It is a file of each release,** with the same version as the app, so that a Mac and its server can be kept alike.
- **It opens no window.** `moonvane` with a folder says so there, rather than look for an Electron that isn't there.

Not chosen:

- **A package on npm.** It would need Node on the server first, and MoonVane isn't published there.
- **A `.deb`.** It updates well, but only on Debian and Ubuntu, and needs a repository to update from.
- **A container.** Sessions need the server's own git, tools and folders, and systemd to keep two users apart
  ([2871](2871-a-servers-sessions-go-on-with-nobody-there.md)).

## Consequences

- A server with an ARM processor has no package yet. It needs a build on such a runner.
- A fix in Node reaches a server only with a newer MoonVane.
- It needs glibc, so Alpine Linux isn't supported.
