# 2258. A background command counts as work, unless it is a server

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

Claude can start a command in the background, such as the full tests, end its turn, and go on by itself once the command
ends. The session then said Idle, and its coordinator counted it as idle, though its work wasn't over
([#2248](https://github.com/snuffish-labs/moonvane/issues/2248)). A subagent that outlives its turn already counted as work.

Of three directions Snuffish picked *It works, and says on what*: the row has the working ring and what Claude calls the
command.

A dev server is started the same way but never ends, so a session that left one running would say that it works for days.
Claude Code doesn't tell the two apart: tried with the real one, a background command has only a description.

## Decision

- What runs beside a session's turns goes from its host to MoonVane as a list, and the row, the chat, the Dock, the phone, Archive
  and the coordinator all read that one list.
- A command is a server when it is started as one, by the names in `packages/core/src/server-command.ts`: a `dev`, `start`,
  `serve`, `watch` or `preview` script, tools such as Vite and nodemon, `docker compose up` without `-d`, `tail -f`. The
  session then stays idle, and says that a server runs.
- A command that MoonVane doesn't know counts as work. Saying Idle over checks that run is the fault to avoid; a server
  that looks like work is the smaller one.
- A turn that ends while such a command runs turns no Dock icon green and sends no finish notification. The turn in which
  Claude reads how the command ended does. A turn that failed still says so at once.
- A monitor counts as work, whatever it watches: it always has a deadline, and Claude goes on at each line it gets.

## Consequences

- A server started by an unknown name shows as work until it is stopped. Its name goes in the list.
- A watcher is called a server too.
- The window can't stop such a command. You ask Claude to, or archive the session.
