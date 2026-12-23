# 0073. MoonVane can say something to a session, and the chat shows who spoke

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

Until now only the user started a turn. A coordinator ([0071](0071-a-coordinator-is-a-session-without-file-tools.md))
gives the sessions it starts a brief, wakes on facts from MoonVane and later passes on what the user decided. Each of
those is a message in a chat where every message so far was the user's, so Claude and the user both have to see that it
isn't theirs, also after a restart.

The Agent SDK (0.3.355) has three fields for a message that nobody typed. They were tried on the real Claude Code CLI
(2.1.355) against a local stand-in for the API:

| Field | What happens |
| --- | --- |
| `origin` with `peer` or `coordinator` | The stored session doesn't keep it, and `getSessionMessages` gives nothing of it back. |
| `isSynthetic` | The message is stored as one from a "non-user source", and `getSessionMessages` leaves it out. |
| `client_composed` | The text arrives as written: Claude Code runs no `/command` in it and attaches no `@file`. |

Without `client_composed`, an `@` and a path in a message attaches that file, also one outside the folder, with no card.
The message's `uuid` is kept in all cases.

## Decision

- **Main sends `say` with the text and who it is by.** `by` is `coordinator` or `moonvane` with a label of a word or
  two, such as `brief`. `Sessions.say` is the only way to send one, and the window has none.
- **It is a turn of its own, and starts once nothing runs.** `SessionHub` keeps it until then and sends one at a time.
  Claude Code takes a message sent during a turn into that turn, and two sent with the priority `later` into one, so
  the chat couldn't tell whose answer is whose. What the user sends while its turn runs goes into that turn, as Send now
  does: the window sends a queued message when a turn ends, and MoonVane may have been first.
- **Main never hears that the user sent something.** The host posts no `sent` for it, so what counts the user's messages
  doesn't count this one.
- **Claude reads one line over it:** "Message from the coordinator, not from the person you work for:". It goes with
  `client_composed`, so a brief that quotes a work item can't run a command or attach a file.
- **Who said it is kept by message id in `~/.moonvane/said.jsonl`.** It stands beside the read-only marks and the
  surfaces, since core reads it when it opens a session and core doesn't know Electron's profile. A rewind copies a
  conversation under new ids, so it writes them down too.
- **A rewind to it leaves the message box alone.** Its words would otherwise go out again as the user's, without the line
  and with its `@file`s attached.
- **The chat never puts it on the user's colour.** It stands on `--surface-high` under a caps label with the name and the
  label, `COORDINATOR · BRIEF`, in weight 400. Folded, the row starts with "Coordinator · brief:". What the user adds
  while that turn runs stands in it under a label of its own, "You".

## Consequences

- Main can start a turn in a session, and spend the user's tokens, without a click. What may send a `say`, and when, is
  for the step that adds each sender to say. Until CO2's proposal card, only tests do.
- A `say` changes nothing about what Claude may do in its turn: the session's mode, folder trust and cards hold as they
  do for a message of the user's.
- `claude --resume` in a terminal shows the line over the message as part of it, since only MoonVane takes it off.
- Without `said.jsonl` an old brief shows as the user's message, with the line over it. When it can't be written, a
  notice in the chat says so.
- When Claude Code has stopped, or stops while the message still waits, a notice in the chat says Claude didn't get it.
  `Sessions.say` answers false only when no process runs, so a sender that needs to know has to look at the session.
- A click on a surface during a turn is taken into that turn too, which left its own turn open for good, and a `say`
  would have waited behind it. The result names the messages it read (`user_message_uuids`), so `Agent` now ends the turn
  of each. A message steered in after a turn's last step gets a turn of its own from Claude Code. `Agent` stays busy for
  it, so a waiting `say` doesn't take that turn for its own.
