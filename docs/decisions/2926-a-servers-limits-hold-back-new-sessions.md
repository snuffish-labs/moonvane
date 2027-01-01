# 2926. A server's limits hold back new sessions, not what you write

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

A server goes on with nobody there ([2871](2871-a-servers-sessions-go-on-with-nobody-there.md)). So it can start more sessions than
its memory takes, work for days on something that went wrong, or use up the plan that you need in the morning. Snuffish
picked boards with three limits on 2026-12-31 (`SV-settings`, `SV-setup` and `SV-server`,
[#2867](https://github.com/snuffish-labs/moonvane/issues/2867)): how many sessions work at the same time, how long they go on
without you, and from which share of the plan nothing new starts. The boards don't say what exactly waits, nor what counts
as you being there.

## Decision

- **A limit holds back what a session was started for,** its first message. The session is there, with its folder and branch,
  and says what it waits for. What you write to a session goes at once: you are there, and you chose to.
  One that waited has its task right after that, so the task is never lost.
- **A session that waits for your answer doesn't count** as working. Else one question at midnight would stop all the others
  until the morning. Once you answer, one more than the limit can work for a while.
- **You are there** while MoonVane is connected, when you open the page on your phone, and with each word of the command that asks
  the host. The next look after the hours are over ends the pause. A pause that you made yourself stays until you end it.
- **Three sessions, 8 hours and 80% hold from the start,** as the boards show them, also on a server that was set up before this.
- **The share of the plan is what Claude Code told a session there last.** Nobody else tells the host. A reading without the time at
  which its window ends holds nothing back, since with no session at work no newer one would come.

Not chosen:

- **Stopping a session that works when the plan reaches the limit.** The board says that nothing new starts, and half a
  turn is often worth less than a whole one.
- **Refusing to start one more.** You would have to come back to start it, with the task in hand.

## Consequences

- A MoonVane that is left open on a computer that stays awake counts as you being there, so the hours don't begin.
- A script that runs `status` each hour does too.
- After a restart of the server the hours begin again, and the plan's share isn't known until a session works.
