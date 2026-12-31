# 2905. A server's sessions are a list of their own, beside those here

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

MoonVane shows the sessions of a server of your own among those here (SV6, boards `SV-window` and `SV-away`,
[2869](2869-sessions-on-your-own-server.md)). They run in the same host as those here, so what they say is the same. But main
also acts on a session's folder, its record and its process: it reads git there, removes the worktree, and ends what a crash
left running by its process number. All of that is on another computer now.

## Decision

- **`Sessions` never has them.** `ServerSessions` keeps them in a list of its own, and only what is safe for both sees the two
  lists joined: the window's rows, its tabs, Needs you and stopping. New code that acts on a session's folder so doesn't reach
  one on the server unless someone lets it.
- **An id says whose it is.** The server counts its sessions and so does MoonVane, so theirs begin with `server-` here.
- **Process numbers from the server are dropped.** One could be another program's here, and MoonVane would end it.
- **The system's own `ssh`, with nothing asked.** It has your keys, your settings and the servers you trust already, and
  MoonVane keeps none of them. An address that needs a password or an answer fails, with what `ssh` said in the log.
- **MoonVane's leaving ends nothing there.** Neither does a crash. It only hangs up.
- **What can't work yet is left out, not shown and refused:** Review, terminals, handoffs, phases and names.

Not chosen:

- **A flag on a session in `Sessions`,** checked wherever main uses a folder. There are dozens of such places, and one that
  is forgotten would act on a path here that happens to have the same name.
- **An SSH library.** It would need your keys, and know nothing of your settings.

## Consequences

- What should work for both is joined by hand, one thing at a time, as Review will be (SV9).
- Finish notices, usage limits, keeping awake and the phone's list only know the sessions here so far.
- A row's place in the list and its group aren't kept when MoonVane quits.
