# 0000. A launch ends what a crash left running

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

When MoonVane is killed, its session host goes with it, but Claude Code doesn't: it finishes the command it is in before it
sees that nobody listens. In a real test a command went on for up to 50 seconds after MoonVane was open again, in 4 of 4
tries ([#2574](https://github.com/snuffish-labs/moonvane/issues/2574)). The chat said that it had stopped, and the new
Claude Code told the user the same.

## Decision

- Main keeps each process a session starts, Claude Code and the commands of `!`, in `session-processes.json`: its pid and
  when it started. A pid alone may be another program's by the next launch.
- The next launch ends those that still run, with everything under them, before the first session comes back. Quitting does
  the same to them, so a crash and a quit now leave the same thing.

Not chosen:

- **Say that the command may still run, and let it.** Then two Claude Codes could be at work in one folder, and the new one
  still wouldn't know what the command came to.
- **End what runs in the session's folder.** That would end your own programs there too.

## Consequences

- A command that would have finished between the crash and the launch still does.
- A server that Claude started so that it outlives Claude Code isn't under it any more, and goes on, as after a quit.
- On macOS, `ps` runs once for each process a session starts, and for those kept from before.
