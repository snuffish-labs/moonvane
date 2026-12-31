# 2869. Sessions on your own server run in the session host, reached over SSH

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

Snuffish wants sessions that go on with the Mac closed, on a server of their own, and asked on 2026-12-31 for
`moonvane --remote-control` there, with setup, settings and management built in. On 2026-12-24 they had chosen no
servers of their own, and [Run in cloud](1546-cloud-sessions-show-their-state-from-github.md) came from that. It stays, beside this.

The session host is already a process of its own that needs no window
([2706](2706-the-session-host-is-a-process-of-its-own.md)). On 2026-12-31 it was tried on one Linux machine, as another
user, over SSH:

- It ran in plain Node, and MoonVane's own code connected to it.
- With the line cut, its session was still there for the next line.
- With the line frozen, as when a Mac sleeps, a new line got nothing until the old one was gone.
- `git fetch` over SSH brought uncommitted changes without touching the session's folder.

No real turn of Claude's was part of the try.

## Decision

**The server runs the session host, and MoonVane reaches it over the system's own `ssh`.**

- **No port of its own.** The Mac comes over SSH, and an iPhone over Tailscale as in
  [1651](1651-the-phone-page-comes-from-moonvane-over-tailscale.md).
- **It runs as a service, under a user without admin rights,** and starts with the server.
- **Claude Code's own login on the server.** MoonVane never handles it.
- **One command does it all.** The first `moonvane --remote-control` asks questions. After that it opens a full-screen view:
  a live menu, details beside it, and a command line. A word after it, such as `status`, prints plain text. Snuffish picked
  this mix of two drawn directions.
- **The view is for looking after the server.** Long conversations and reading changes stay in MoonVane.
- **A session can't answer its own approval, raise its limits or pair a device with the command.** Its Bash runs on the
  same server, so the words that do this wait until that is settled (SV3).

Not chosen:

- **All of MoonVane on the server.** Nearly 400 kinds of message between the window and main would cross the network.
- **Claude Code's own `claude remote-control`.** It works today, but shows its sessions on claude.ai and not in MoonVane.
- **Tabs in the terminal.** Seven don't fit in a narrow one.

## Consequences

- Claude works with nobody connected, which [2718](2718-sessions-go-on-in-a-new-build.md) and
  [2786](2786-sessions-go-on-after-a-crash.md) end after 10 minutes. The step that changes this for a server (SV2) brings
  a record of its own.
- Much of MoonVane reads files on the Mac. Sessions on a server start with few features, and get more one at a time.
- The Mac and the server can run different builds, and both must speak the same version of the line.
- The server is for one person: a Claude plan is for its owner alone.
