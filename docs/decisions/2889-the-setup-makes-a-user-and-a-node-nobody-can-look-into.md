# 2889. The setup makes a user of its own, and a Node that its sessions can't look into

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

A server's host has to run as another user than the one who signs in, behind sockets its own user can't open
([2871](2871-a-servers-sessions-go-on-with-nobody-there.md)). That keeps a session's command from the sockets, but not from
the host itself. Two programs of one user can debug each other where `kernel.yama.ptrace_scope` is 0 or missing, as it is on
some Linux systems. I tried it: a command could then open the host's memory and write there, and so answer its own approval.

## Decision

- **`setup` makes the user `moonvane`,** with its home in `/var/lib/moonvane`, and refuses one that was there for something
  else or that could become root. You sign in as yourself, and `sudo` asks for your password.
- **The host's Node may be run but not read by that user** (mode 711, owned by root). Linux then gives the running host's
  files in `/proc` to root, and lets no program of the same user debug it, whatever the system's setting is.
- **The host looks as it starts,** and refuses to run when a session could get into it.
- **The service can't gain rights** (`NoNewPrivileges`), so `sudo` does nothing in a session.
- **The server stays that of who set it up.** The sockets are for one user, and an update by root would else lock them out.
- **What runs as that user in your terminal gets a terminal of its own,** since a session can change what `gh`, `az` and
  git read, and a program in yours could type into it.
- **`setup` can be run again,** from the same package or a newer one, and `remove` leaves what the sessions made.

Not chosen:

- **Setting `kernel.yama.ptrace_scope` to 1.** It changes the whole server, for everyone on it, and not every kernel has it.
- **systemd's user services.** They need no password, but would run as whoever signs in, which is what has to be apart.

## Consequences

- Sessions can't use `sudo`, so you install what a repository needs on the server yourself.
- The sessions share one user. One session can read and change what another works on.
- Someone who can become root on the server can do all that a session can't.
