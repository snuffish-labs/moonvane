# 2871. A server's sessions go on with nobody there, behind a socket they can't open

- **Status:** Accepted
- **Date:** 2026-12-31
- **Narrows:** [2718. Sessions go on while you restart into a new build](2718-sessions-go-on-in-a-new-build.md) and
  [2786. Sessions go on after a crash or a force quit](2786-sessions-go-on-after-a-crash.md), whose 10 minutes no longer
  hold for a host on a server

## Context

On a server ([2869](2869-sessions-on-your-own-server.md)) the session host has to run on with the Mac closed. On your own
computer it ends 10 minutes after MoonVane is gone, and stops listening while one is there. The second is also what keeps
a session from answering its own cards: its commands run as the same user as the host, so they could open its socket.

A host that stays can't do that. When a Mac sleeps, its line stays open and says nothing, and the next one has to get in.
So it listens all the time, and something else has to keep its sessions out.

## Decision

- **It stays until the server stops it.** No time runs out, it stays with no session too, and the word `end` from a
  MoonVane only closes that line. How long Claude may work is for limits (SV11).
- **The next MoonVane takes over at once** from one that is still connected, which then hears no more. One that hangs is let
  go of once 64 MB wait for it.
- **systemd opens the socket, for another user.** The service's user, and so each session's command, can't open it. You
  sign in to the server as the user who can. The host looks at the socket as it starts, and refuses to run on one that its
  own user can open, so it doesn't run as root either.
- **It writes down its sessions,** with what they are started again with. After a restart they come back with their
  conversation, idle: Claude doesn't go on by itself with a turn that was cut off, since part of it may be done. One that
  ended before the restart, by you or in a crash, doesn't come back by itself.
- **Claude Code's own login on the server pays,** whatever sign-in a MoonVane sends along
  ([2408](2408-a-session-can-use-claude-codes-own-login.md)).
- **It keeps what holds, not all that was said.** Past 2,000 messages with nobody there, the next one starts from how the
  sessions are then. What the sessions log goes to the server's own log.
- **What only MoonVane can do fails at once** when none is there, and Claude is told, rather than wait for days. Only the
  check that ends a plan's phase waits for one, since a phase must not pass unchecked.

Not chosen:

- **A secret that MoonVane shows, as a phone does.** The host and its sessions are one user, so a session could read or
  replace what the host checks it with. Two users are kept apart by Linux itself.
- **Running each session's commands as yet another user.** Claude Code and its commands share the folder, git and the
  tools, and would need rights set up for each.

## Consequences

- Setting up a server needs `sudo` once, for the user, the service and its socket.
- The host's user can still change the host's own files, as a session on your computer can change MoonVane's.
- Where Linux lets one program of a user debug another (`kernel.yama.ptrace_scope` at 0), a session's command could still
  get into the host. Setting a server up has to check that (SV4).
- What a turn cost, and a card that was answered elsewhere, can be missing for a MoonVane that comes after a long time.
- It needs Linux with systemd. A Mac as the server isn't supported.
