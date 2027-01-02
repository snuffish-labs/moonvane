# Server command

The words of `moonvane --remote-control`, which runs and manages MoonVane's sessions on a server of your own
([decision 2869](../decisions/2869-sessions-on-your-own-server.md)). `src/server/remote-words.ts` lists them
(`REMOTE_WORDS`), and `tests/docs/server-command-reference.test.ts` fails when the words here and that list differ.

[Run sessions on your own server](../guide/run-sessions-on-your-own-server.md) goes through it from the start.

The command comes in `moonvane-server-<version>-linux-x64.tar.gz`, a file of each release
([decision 2886](../decisions/2886-a-server-gets-one-file-with-its-own-node.md)). It needs Linux on x64 with systemd, glibc
and git. To set a server up, unpack the file there and run `bin/moonvane --remote-control` in its folder.

## Words

| Word | Does |
| --- | --- |
| `status` | How the server and its sessions are doing |
| `start <repository> <task>` | Start a session on a branch of its own |
| `stop <session>` | Stop one after its turn, by its number or name |
| `pause` | Stop sessions where they work, and start nothing new |
| `resume` | Go on after a pause |
| `provider [<provider>]` | Show or change the server's default provider (claude or antigravity) |
| `limits [at-once 3] [hours 8] [plan 80]` | How much goes on at once, without you, and of your plan |
| `alerts [sessions on] [server on]` | Which alerts go to your iPhone |
| `clone <address>` | Put a repository on the server |
| `delete <repository> [--yes]` | Delete one there, with its worktrees. It says first what is only there |
| `trusted` | The repositories whose settings load without asking |
| `forget <repository>` | Have its new sessions ask again before they load its settings |
| `view <word>` | The full-screen view, opened on a word such as logs or clone |
| `check` | How each part of the server is, and how to mend it |
| `logs` | The last 200 lines the service logged |
| `setup` | Put MoonVane on this server, or do so again |
| `update [--now]` | Get the newest release, once the sessions that work are done |
| `sign-in <account>` | Sign the server in to claude, antigravity, github or azure |
| `sign-out <account>` | Sign the server out of one of them |
| `pair` | Let your iPhone reach the server, over Tailscale |
| `phones` | The phones that may reach it, and when each was here last |
| `unpair <phone>` | Take one off, by its number or name. It can do nothing from then on |
| `commits-as <name> <email>` | Who the sessions' commits are made by |
| `remove [--yes]` | Take MoonVane off this server. What the sessions made stays |
| `serve` | Run the sessions. systemd starts this, with its sockets |

A word that fails says why on stderr and exits with 1. With no word, the command opens
[the setup](#the-setup) or [the view](#the-view) in a terminal, and lists the words in a script and on a computer that can't be a server.

## The setup

On a server where MoonVane isn't yet, the command goes through what the server needs, one question at a time: the server
itself, MoonVane, which coding agent to run (`Claude Code`, `Antigravity` or both, with a default), sign-in for only the
provider(s) you picked, GitHub, Azure DevOps, who the sessions' commits are made by, how many sessions work at the
same time and your iPhone. ↑ ↓ choose an answer, ↵ goes on and esc stops. You can skip GitHub, Azure DevOps and the
iPhone. When all is done, the view opens.

The setup runs the words under [*Words*](#words), and what it finds done on the server it doesn't ask. So after a stop the
same command goes on where you left, but asks again for what you skipped. Once the server has a session, the command
opens the view instead.

## The view

A menu says how each part of the server is, and what you choose in it shows beside it. It looks again every 2 seconds, and
at the accounts every minute. In a terminal with fewer than 80 columns, such as on a phone, the menu is the whole screen
and an item opens over it.

| Key | Does |
| --- | --- |
| j k, ↑ ↓ | Choose in the menu, or in what you opened |
| ↵, l, → | Open what is chosen, or do what the chosen row says |
| esc, h, ← | Go back |
| h l, ← → | Less, more, or off and on, on a row between ‹ and › |
| 1 to 9 | Answer what the session waits for |
| v | Read all that the session says and asks, when it doesn't fit |
| p | Pause all, or go on |
| n | Write a start of a session |
| s | Write a stop of the chosen session |
| f | Write a forget of the chosen repository, when its settings load without asking |
| : | Write any of the words. ⇥ completes one, and ↑ ↓ choose another |
| q, ⌃C | Leave. The sessions go on |

- **Sessions** has those that wait for you first. Under them is what Claude said last in the chosen one, what it asks, and
  which work is only on the server. You answer questions, approvals and the trust in a folder's settings there. What it can't
  show, such as a surface where you pick more than one, you answer in MoonVane.
- **Devices** says whether a MoonVane is connected from your computer, and when each paired phone was here last. ↵ on
  *Pair an iPhone* shows a code to scan. ↵ on a phone writes `unpair` and its number on the command line, and a second ↵
  takes it off.
- **Repositories** says which load their settings without asking. ↵ on one writes a `start` in it.
- **Settings** has the server's default provider (`Claude` or `Antigravity`), [limits](#limits) and *Alerts on your phone* (*A session needs you* and *The server needs
  you*, each `on` or `off`). h and l change the chosen one. Under them it says that an update waits for your word, and
  where the repositories are.
- **A key you press within half a second after a question comes up doesn't answer it,** since you pressed it for what stood
  there before.
- `start`, `stop`, `pause`, `resume`, `limits`, `alerts`, `clone`, `sign-out`, `unpair` and `forget` say under the view what came of them. The other
  words take the terminal while they run, since they ask for a password or print more. `update` and `remove --yes` end
  the view.

## What each does

- **`status`** prints a line per session: its state, number, name, how long it has been in that state, and which work is
  only on this server (commits not pushed, files not committed, or no remote to push to).
- **`start`** takes a repository in `~/repos` of the service's user, as `owner/name`, or as `name` when only one owner has
  it, with an optional `--provider claude|antigravity` before it (defaulting to the server's default provider). It pulls
  the clone first, and starts nothing when that fails. The session gets a
  [worktree](../glossary.md) in the service's state folder, on a branch named after the task. The task is the rest of the
  line, in quotes or not.
- **`clone`** takes the address of a repository on GitHub, in Azure DevOps or anywhere else that the service's user can
  reach, or `owner/name` for one on GitHub. It clones those two over HTTPS with the server's [sign-in](#words), whichever
  address you give, and uses no password or token in it. The clone goes to `~/repos/<owner>/<name>` of the service's user. In
  Azure DevOps the owner is the project.
- **`delete`** says which work of a repository is only on the server: commits not pushed on any branch, files not committed
  and stashes, in the clone and in the sessions' worktrees. With `--yes` it deletes them all, also the files that git ignores.
  It does nothing while a session works in the repository.
- **`trusted`** lists the repositories you ticked *Remember* for on the card that asks whether to load a repository's settings.
  A new session there loads them without asking while its hooks, permissions and MCP servers are the same.
- **`forget`** takes that back for one, as `owner/name`, or as `name` when only one trusted repository has it. Its sessions
  that run keep what they loaded. `delete` forgets the repository too.
- **`stop`** lets Claude finish the turn it is in. What Claude left running beside it counts as working too,
  but a dev server doesn't. A session that isn't working, or that waits for you, stops at once, and so does one that you
  stop twice. Its folder stays, and the word says what is only there.
- **`pause`** stops Claude in the middle of a turn, in each session that works, and its subagents and commands in the
  background, but no dev server. A session that waits for you keeps its question. Until `resume` no session starts, and
  one that begins to work is stopped within 2 seconds, also after a restart.
- **`resume`** tells the sessions that were stopped to go on.
- **`provider`** prints the server's default provider (`Claude` or `Antigravity`), or switches it when given `claude` or
  `antigravity`.
- **`limits`** says the server's [limits](#limits). With one or more of them and a number each, it changes those.
- **`alerts`** says which alerts go to your iPhone (`sessions` for a session that needs you, `server` for the server
  itself, both `on` at first). With `sessions on|off` or `server on|off`, it changes those.
- **`setup`** makes what is under [*What the setup makes*](#what-the-setup-makes), starts the service and does `check`. It
  asks for your password, through `sudo`. It does nothing while a session works or waits for your answer, since the
  service starts again. The server stays that of the user who set it up first, also when root does it again.
- **`update`** gets the package of the newest [release](https://github.com/snuffish-labs/moonvane/releases/latest), and uses
  it only when it holds what GitHub says it does. The service starts again for it, so it first waits until the sessions
  that work are done. No session begins meanwhile, and ⌃C ends the wait and leaves the server as it is. With `--now` Claude
  is stopped in those sessions and goes on after. While a session waits for your answer it does nothing, since that question
  would be lost. Claude Code comes with MoonVane, so this updates it too. Nothing updates by itself.
- **`view`** opens [the view](#the-view) with the logs in front, with `clone` ready for an address, or with another word done
  first. MoonVane runs it for the buttons under Settings › **Your server**. It needs a terminal.
- **`check`** exits with 1 when something is wrong that sessions can't work without. GitHub, Azure DevOps
  and an iPhone aren't, since not every server needs them.
- **`sign-in`** runs `claude auth login`, `agy login --no-browser`, `gh auth login` or `az login` as the service's user,
  in your terminal. MoonVane sees neither the password nor the sign-in. git then uses it too, for GitHub and for
  `https://dev.azure.com`. The server needs `agy`, `gh` and `az` only for the accounts you use.
- **`sign-out`** has the same tools sign out, for claude, antigravity, github or azure. Without a signed-in provider, no
  new session there can go on.
- **`pair`** shows a QR code and a code to type, for one phone, for two minutes. The server needs
  [Tailscale](https://tailscale.com/download/linux), signed in with the account that the iPhone uses. The first time,
  root has Tailscale carry the server's address on your own network to MoonVane, and nobody outside that network gets
  there. Tailscale may then ask you to turn on HTTPS, and shows where.
- **`phones`** lists each with a number, its name, when it was here last and when you paired it, and why they can't come
  when they can't.
- **`unpair`** ends what the phone shows at once.
- **`remove`** says how many sessions end, and which work is only on the server, in every repository there and in the
  worktrees of sessions that ended. With `--yes` it takes away the service, the
  sockets, the program and the address that `pair` had Tailscale make. The service's user stays, with the repositories, the worktrees and the sign-ins.

## Limits

- **`at-once`** is how many sessions work at the same time, 3 at first. One more that is started waits until another is idle.
  It takes a number or `none`.
- **`hours`** is how long the sessions go on without you, 8 at first. Then they pause until you look. It takes a number or
  `always`.
- **`plan`** is the share of Claude's 5-hour limit from which no new Claude session begins, 80 at first. It waits until
  the limit starts over, and does not hold back Antigravity sessions. It takes a percentage.

What counts:

- **A session that waits** has its folder and its branch already, and its row says what it waits for. Those that wait begin in
  the order you started them.
- **They hold back new sessions only.** What you write to a session goes to Claude at once, also when as many as may work do.
  A session that waited begins then, and has its task right after what you wrote.
- **A session that waits for your answer** doesn't count as working.
- **You look at the server** when MoonVane is connected, when you have its page open on your iPhone, and with any word of the
  command that asks the service. A pause of your own stays until you [resume](#what-each-does).
- **What is used of the plan** is what Claude said last to a session there. Until a session has heard it, nothing is held back.

## What the setup makes

| What | Where |
| --- | --- |
| The user `moonvane`, which runs the sessions and has no admin rights | Its home is `/var/lib/moonvane` |
| Its repositories | `/var/lib/moonvane/repos/<owner>/<name>` |
| The sessions' worktrees | `/var/lib/moonvane/sessions/worktrees` |
| The program | `/opt/moonvane`, with a link at `/usr/local/bin/moonvane` |
| The phones' port, which systemd holds so that no session can take it. Setup stops when something else has it | `127.0.0.1:47831` |
| The paired phones, as a hash of each one's secret | `/var/lib/moonvane/phones.json` |
| The service and its sockets | `moonvane.service` and `moonvane.socket` in `/etc/systemd/system` |

## What MoonVane uses

MoonVane runs `moonvane --remote-control line` over SSH. It joins what MoonVane and the service say to each other through
`/run/moonvane/line`, and isn't for you to type. MoonVane goes to the address under Settings › **Your server**
([`serverAddress`](settings.md)), with the keys and the settings that `ssh` in your terminal uses, and asks you nothing: the
address must work there without a password first. Settings › **Your server** › **Its view** runs `moonvane --remote-control` in a
terminal in the same way, and there `ssh` can ask you. That socket too is only for the user who signs in to the server, and
nothing on it can be reached over the network without SSH.

One MoonVane uses the server at a time, and the last that comes has it. The one before says that it can't reach the server
until you go back to its window, which takes the server back.

## Who can use it

The words about sessions and `check` ask the running service over `/run/moonvane/command`. systemd opens that socket for the user
who signs in to the server. The service's own user can't open it, so what Claude runs in a session can't stop, start or
resume anything, or pair a phone. A phone you paired can do less than the command: answer once, take that back, write to
a session and put a server alert away. The others need root, which that user can't get ([decision 2871](../decisions/2871-a-servers-sessions-go-on-with-nobody-there.md)).
