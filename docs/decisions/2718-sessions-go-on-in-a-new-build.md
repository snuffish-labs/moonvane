# 2718. Sessions go on while you restart into a new build

- **Status:** Accepted
- **Date:** 2026-12-31
- **Narrows:** [2658. A launch ends what a crash left](2658-a-launch-ends-what-a-crash-left.md), which spares what runs under a
  host that was left on purpose, and [2009. Quitting asks, and can wait](2009-quitting-asks-and-can-wait.md), where *Quit when
  they are done* was the default

## Context

Snuffish quits MoonVane mostly to start a newer build, several times a day. Each time every session was cut off in the
middle of its turn. Snuffish picked a handover on 2026-12-31: the sessions go on in the old build, and move to the new one.

## Decision

- Only a restart into a new build leaves the host. An ordinary quit and a crash end the sessions, as before.
- You say so in the question that quitting asks: *Quit, they go on* is its default. MoonVane can't tell by itself why you
  quit. Snuffish picked this on 2026-12-31 over a button in *Newer build* and over starting the new build beside the old.
- A session that is still in a turn says so under *Working* in its chat. Snuffish picked this over its row in the sidebar.
  A strip over the window, which counted such sessions and could move them at once, was built beside it and taken out the
  same day, at Snuffish's ask.
- The new build shows the old host's sessions and answers their cards. Each session moves when it has nothing left to do.
- The two builds pass on the window's messages as they are, with one version number (`SPEAKS`) raised by hand.
- A host that nobody comes to ends after 10 minutes, so Claude never works on unseen.
- A server that Claude left running ends when its session moves: the new Claude Code can't take over a process of the old.

Not chosen:

- **A host that always runs on, also after a quit.** Claude would work with nobody to answer its cards, and a quit would no
  longer stop it.
- **A session that stays in the old host for as long as it lives.** It would never get what the new build brings, and each
  restart would leave another host.
- **Numbering every message, to repeat what was lost.** The host keeps what is said while nobody listens, so nothing is.
- **Attaching after a crash.** Nobody can tell a crash from a MoonVane that hangs and still has its sessions.

## Consequences

- For a while two builds run at once. A build that changes what the window and a session say to each other must raise
  `SPEAKS`, and its first restart cuts the sessions off.
- A call that MoonVane had begun as it quit, such as a click in the app, fails, and Claude looks what came of it.
