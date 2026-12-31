# 2883. A server's command has a socket of its own, and a pause stops Claude at once

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

`moonvane --remote-control` manages the sessions on a server ([2869](2869-sessions-on-your-own-server.md)). The words run
on the same server as the sessions, whose Claude can run any command there. A session must not be able to resume a server
that you paused, or later to answer its own approval. The host already refuses to run on a socket that its sessions can
open ([2871](2871-a-servers-sessions-go-on-with-nobody-there.md)), but only one MoonVane at a time can be on that one, and
a command there would push it off.

## Decision

- **The command has a second socket,** which systemd opens for the user who signs in, and which the host checks in the same
  way. Each line on it is one ask and one answer.
- **`stop` waits for the turn, `pause` doesn't.** You stop one session when you are done with it, and half a turn helps
  nobody. You pause the server when something is wrong or your plan runs low, and then each minute counts. A session that
  waits for you keeps its question, because a stop would take that away.
- **A pause holds.** It is written down, and what begins to work anyway, such as on a message that waited, is stopped within
  2 seconds.
- **`start` pulls first, and starts nothing when that fails.** Nobody else brings a clone on the server up to date, and a
  session on old code finds out only when it pushes.
- **A session that the command starts has an id of its own kind,** `s1` and up. MoonVane counts plain numbers itself, also
  while it isn't connected.

Not chosen:

- **A password or a question before a word.** The service's user could read or answer it as well as you.
- **The words over MoonVane's own line.** `status` in a script would then disconnect your Mac.

## Consequences

- The service needs two sockets, so setting one up makes both (SV4).
- A MoonVane that is connected while the command starts a session has to be told of it (SV6).
- Anyone who can sign in as the user who set the server up can use every word.
