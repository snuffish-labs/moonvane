# 2706. The session host is a process of its own

- **Status:** Accepted
- **Date:** 2026-12-31
- **Supersedes:** the `utilityProcess` of [0030. Multiplex sessions in one shared utilityProcess](0030-shared-session-host.md);
  one process still hosts every session

## Context

Snuffish quits MoonVane mostly to start a newer build, and that cuts every session off. Sessions that go on meanwhile
([#2690](https://github.com/snuffish-labs/moonvane/issues/2690)) need a host that can outlive the MoonVane that started it.
Electron ends a `utilityProcess` with the app, and its `MessagePort`s can't reach another app.

## Decision

- The session host is MoonVane started once more without a window: `dist/main/start.js` reads `--session-host=<socket>` and
  runs core's pool in place of the app. The pool and the sessions are as they were.
- It listens on a Unix socket, 0600 in a new temporary folder that is 0700: a socket's path has room for about 100
  characters, which a profile's can pass. The first MoonVane that
  comes is the only one: the host stops listening then, and the socket's file goes.
- MoonVane and the host send lines of JSON (`@moonvane/core/host-line`). A window's messages to its session pass main, since
  a port can't cross a socket.
- The host stops its sessions and ends when that MoonVane goes, by a quit or a crash. Nothing outlives MoonVane yet.

Not chosen:

- **A Node of its own in the package.** It would hold about 80 MB less memory with no session open, and make the download
  43 MB bigger. It would also be a second runtime to keep up with Electron's.
- **The packaged app as plain Node** (`ELECTRON_RUN_AS_NODE`). The fuse that allows it lets any program run its own code as
  MoonVane, with what the system lets MoonVane do.
- **A port on localhost.** Every user of the computer and every page in a browser can reach one.
- **A password for the socket.** A program that can open the folder can read whatever MoonVane keeps the password in.

## Consequences

- The host runs without Chromium's sandbox and in one process. It never opens a page, so there is nothing to keep in.
- A crash of MoonVane now stops the sessions as a quit does, with the commands they run. Only when the host dies too does
  the next launch have something to end ([decision 2658](2658-a-launch-ends-what-a-crash-left.md)).
- macOS can take the host for MoonVane when you open the packaged app, and brings that forward in place of opening it. So
  the host opens MoonVane itself when it is brought forward. The Package workflow tries it on a Mac.
- The host's resident memory reads about 13 MB higher than the utility process's. About 10 MB of that is Electron's own
  program file, which it shares with MoonVane.
- `app.getAppMetrics()` doesn't know the host. The performance page finds it by its pid.
- Settings that Electron reads from the command line, such as a proxy, aren't passed on: the host uses none of Chromium's
  network.
