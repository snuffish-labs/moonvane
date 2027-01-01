# NNNN. An update of the server waits for the sessions that work

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

`moonvane --remote-control update` puts a newer MoonVane on the server, and the service starts again for it. It stopped the
sessions that worked and told them to go on after, and the board `SV-server` said so. But a turn that is cut off has done half
of something, and Claude has to find out which half. The step ([#2867](https://github.com/snuffish-labs/moonvane/issues/2867)),
which Snuffish said yes to on 2026-12-31, says that the sessions finish first.

## Decision

- **An update waits until no session works,** for as long as that takes. The package is there by then, so the service is away for
  seconds.
- **No session begins meanwhile.** Else one that waits for its turn would begin each time another is done, and the update would
  never come. What you write to a session goes on as ever, and the update waits for that too.
- **The wait is held by asking again.** The command asks the host every 3 seconds, and each ask holds for 10. So ⌃C, a lost
  connection or a crash leaves nothing held that somebody would have to let go.
- **A wait counts as you being there,** as an open MoonVane does
  ([2926](2926-a-servers-limits-hold-back-new-sessions.md)). Else the hours without you could end in the middle of it, and pause
  the sessions that were to finish.
- **`--now` does what `update` did before,** for when you don't want to wait.
- **A session that waits for your answer stops the update,** as before, also when it asks during the wait. Its question
  can't be kept through a restart, and a wait for it could hold up the other sessions all night.
- **The command keeps `sudo`'s permission fresh while it waits** (`sudo -n -v` each minute). You typed the password at the start,
  and may not be there at the end. It ends with the command.
- **The board says "Sessions that work finish first."** in place of the old sentence.

Not chosen:

- **Updating by itself.** The service has no admin rights, and giving root a timer that installs what it finds is more than
  Snuffish asked for. It is on the plan's list of ideas.
- **A wait in the service,** so that you could close the terminal. The service can't install anything, so somebody with the
  password has to be there at the end.

## Consequences

- The terminal, or the view in Settings, has to stay open until the update is done.
- A command that runs in the background of a session, such as a long build, counts as work.
