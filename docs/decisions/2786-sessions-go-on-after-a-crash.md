# 2786. Sessions go on after a crash or a force quit

- **Status:** Accepted
- **Date:** 2026-12-31
- **Narrows:** [2706. The session host is a process of its own](2706-the-session-host-is-a-process-of-its-own.md) and
  [2718. Sessions go on while you restart into a new build](2718-sessions-go-on-in-a-new-build.md), where a crash ended the
  sessions, and [2658. A launch ends what a crash left running](2658-a-launch-ends-what-a-crash-left.md), which now holds
  for what the next launch doesn't go on with

## Context

A session host already outlives MoonVane when you quit for a new build. A crash still cut every session off, though the
host and Claude Code were unharmed. On 2026-12-31 Snuffish picked that they go on, over letting them finish their turn only,
and over stopping them as before.

## Decision

- A host whose line to MoonVane breaks keeps its sessions, as if MoonVane had left for a new build: for 10 minutes, or until
  the next one comes. One with no session ends at once.
- MoonVane says `end` when the host is to stop. An ordinary quit says so, and so does every exit of its own, also one where
  a stop took too long. Only a MoonVane that is killed or crashes doesn't.
- MoonVane writes where its hosts are, with their sessions, each time a session starts or ends. A quit deletes the file.
- The next launch goes on with them as after a new build: cards wait again, and each session moves once it has nothing left
  to do.
- After it has gone on with sessions, MoonVane writes the file again only once it has run for a minute. So when a session
  makes MoonVane crash, the launch after that one stops it.
- Force quit is a crash to the host: nothing tells them apart. It no longer stops Claude at once. Quit does.

Not chosen:

- **Let each session finish its turn, then stop.** What Claude runs beside its turns would be cut off, and a message
  that waits for the turn's end would not go in.
- **Tell a crash from a MoonVane that hangs.** It isn't needed: a second launch ends one that hangs before it starts, and the
  host then sees the line break.
- **Number every message, to repeat what was lost.** What holds, such as an open card or the turn, is told again anyway.

## Consequences

- Claude can work for up to 10 minutes with no window open, also when you force quit to stop it. A card waits meanwhile.
- What a session said in the last moment before a crash can be lost when it is only counted, such as what a turn cost.
- The host of a build from before this one stops its sessions when a line says `end`, since it can't read that. So `SPEAKS`
  stays as it is.
