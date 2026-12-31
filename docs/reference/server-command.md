# Server command

The words of `moonvane --remote-control`, which runs and manages MoonVane's sessions on a server of your own
([decision 2869](../decisions/2869-sessions-on-your-own-server.md)). `src/server/remote-control.ts` lists them
(`REMOTE_WORDS`), and `tests/docs/server-command-reference.test.ts` fails when this page and that list differ.

Nothing sets a server up yet (SV4), and MoonVane can't connect to one yet (SV6). Until then the words work only where
the service and its two sockets were made by hand.

## Words

| Word | Does |
| --- | --- |
| `status` | How the server and its sessions are doing |
| `start <repository> <task>` | Start a session on a branch of its own |
| `stop <session>` | Stop one after its turn, by its number or name |
| `pause` | Stop Claude where it works, and start nothing new |
| `resume` | Go on after a pause |
| `serve` | Run the sessions. systemd starts this, with two sockets |

A word that fails says why on stderr and exits with 1. With no word, the command lists them.

## What each does

- **`status`** prints a line per session: its state, number, name, how long it has been in that state, and which work is
  only on this server (commits not pushed, files not committed, or no remote to push to).
- **`start`** takes a repository in `~/repos` of the service's user, as `owner/name`, or as `name` when only one owner has
  it. It pulls the clone first, and starts nothing when that fails. The session gets a
  [worktree](../glossary.md) in the service's state folder, on a branch named after the task. The task is the rest of the
  line, in quotes or not.
- **`stop`** lets Claude finish the turn it is in. What Claude left running beside it counts as working too,
  but a dev server doesn't. A session that isn't working, or that waits for you, stops at once, and so does one that you
  stop twice. Its folder stays, and the word says what is only there.
- **`pause`** stops Claude in the middle of a turn, in each session that works, and its subagents and commands in the
  background, but no dev server. A session that waits for you keeps its question. Until `resume` no session starts, and
  one that begins to work is stopped within 2 seconds, also after a restart.
- **`resume`** tells the sessions that were stopped to go on.

## Who can use it

The words other than `serve` ask the running service over `/run/moonvane/command`. systemd opens that socket for the user
who signs in to the server. The service's own user can't open it, so what Claude runs in a session can't stop, start or
resume anything ([decision 2871](../decisions/2871-a-servers-sessions-go-on-with-nobody-there.md)).
