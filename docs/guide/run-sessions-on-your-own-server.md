# Run sessions on your own server

Run sessions on a Linux server of your own, so they go on with this computer closed. MoonVane shows them among those
here, and you read, write and answer as in any other. They run with Claude Code (bundled with MoonVane) or Antigravity
(`agy`, if installed), signed in on the server.

You need:

- A server with Linux on x64, systemd, glibc and git, where you may use `sudo`.
- SSH to it with a key, without typing a password.

This page follows what MoonVane does in its tests. The way over SSH to a real server isn't tried yet.

## Set the server up

1. On the server, get `moonvane-server-<version>-linux-x64.tar.gz` from
   [the newest release](https://github.com/snuffish-labs/moonvane/releases/latest) and unpack it. Release 0.1.0 doesn't have
   the file. Until a newer one is out, make it from MoonVane's code with `npm ci`, then
   `npm run package:server`, which puts it in `release/` (on macOS, it uses Docker for the Linux steps).
2. In the folder you unpacked, run `bin/moonvane --remote-control`.
3. Answer what it asks: which coding provider(s) to use (Claude Code, Antigravity or both, with your default), sign-in for
   only the provider(s) you picked, then GitHub, Azure DevOps, whose name the commits have, how many sessions may
   work at the same time and your iPhone. You can skip GitHub,
   Azure DevOps and the iPhone.
4. When its menu shows, press Q. What you set up goes on without it.

From then on the command is `moonvane --remote-control`, in any folder.

## Connect MoonVane to it

1. In a terminal on this computer, run `ssh` with the server's address once, such as `ssh sam@north.example.com`. If it asks
   whether you trust the server, answer there. MoonVane never answers that for you.
2. In MoonVane, open Settings (⌘,) and then **Your server**.
3. Write the same address in **Where it is** and press **Connect**.

![Settings › Your server before you connect one: set the server up, with Copy, then a field for where it is with Connect, then that MoonVane reaches it](images/your-server.png#gh-dark-mode-only)
![Settings › Your server before you connect one: set the server up, with Copy, then a field for where it is with Connect, then that MoonVane reaches it](images/your-server-latte.png#gh-light-mode-only)

The page then has the server's name and **reached now**. MoonVane keeps the address and no key. It opens no port on the
server, and only the user who set the server up can reach the sessions.

## Start a session there

Put the repository on the server first, once. In a terminal there, signed in to GitHub or Azure DevOps as the setup asks:

```sh
moonvane --remote-control clone https://github.com/acme/shop-web
```

Then start sessions from home, in your own clone of it:

1. Press ⌘N, pick the folder and write the task.
2. Press **This folder** in the message box and choose **Run on north** (4), with your server's name.
3. Pick a mode and a model (from Claude or Antigravity) if you want others than the server's default.
4. Press **Send** (↵).

The server brings its clone up to date, and the session gets a branch and a folder of its own there. It starts from what is
on GitHub or Azure DevOps. So when commits or files here aren't there yet, a line under the buttons counts them. Push them
first if the task needs them.

When the row can't be picked, it says why: north can't be reached, is paused, has no clone of this repository, or needs a
newer MoonVane.

You can also start one on the server itself. Run `moonvane --remote-control`, press N, and write the repository and the task:
`start acme/shop-web Fix the cart total`.

## Work with it

- **Its row** has the server and the repository on the last line, such as `north · acme/shop-web`.
- **What it asks** is in Needs you, and you answer there or in the chat. When the repository has project settings, a new
  session asks whether to load them. Tick **Remember** there, and the next ones in that repository don't ask until those
  settings change. **Forget trust** on the repository's row, under [*Look after it*](#look-after-it), has it ask again.
- **To stop it,** right-click its row and pick **Stop on north**. Its folder stays on the server.
- **To see what it changed,** press ⇧⌘R (Ctrl ⇧ R on Linux). [Review](review-changes.md) reads
  the folder on the server, also what isn't committed. Your comments and edits go there too.
- **Its files are on the server.** So the terminal, the app beside the chat, Hand off and Rename aren't there for it, and a
  file from this computer can't be attached. Paste its text, or an image.

## Bring one home

A session there can go on here, for example to try what it made in the app, or to work without a network.

1. Open it, and click where the title bar says its place, such as **north · acme/shop-web**.
2. Choose **On this Mac** (2), or **On this computer** on Linux. The row says what comes along.
3. If Claude is working, pick **Stop and bring home** (↵) or **Bring home when its turn ends** (E). One that was stopped goes on
   here by itself.

**Bring home** in the menu of its row does the same.

![The title bar's menu for a session on north: On north, with a tick, goes on with this Mac closed; On this Mac brings the chat, 2 commits and 3 files not committed](images/bring-home-from-your-server.png#gh-dark-mode-only)
![The title bar's menu for a session on north: On north, with a tick, goes on with this Mac closed; On this Mac brings the chat, 2 commits and 3 files not committed](images/bring-home-from-your-server-latte.png#gh-light-mode-only)

It comes whole: the conversation, the branch with its commits, the files that aren't committed, and what you wrote in its message
box or in Review. MoonVane puts them in a
[worktree](work-in-a-new-worktree.md) of your own clone, so the folder you work in stays as it is. In the chat a line says when it
came home, and the session ends on the server.

What git ignores stays there, such as installed dependencies, and so do the programs it had started. Nothing is staged any
more, and you can't rewind the files to before it came home.

When it can't come, MoonVane says why, and the session goes on on the server:

| It says | Do this |
| --- | --- |
| You haven't worked in acme/shop-web on this computer | Start a session in your clone of it once. MoonVane finds the clone by that. |
| Its folder is on no branch now, or a merge is under way | Have Claude finish the rebase or the merge there first. |
| It goes on here already | The line was cut as it came the last time, so there are two. Archive the one you don't want: the one here, or with **Stop on north** the one there. |
| It went on there meanwhile | Claude did more while it was on its way. Try again. |

A session here can't be sent to the server yet.

## Look after it

Settings › **Your server** says how the server is. Each part also says it in the list at the left, such as **1 needs you**
beside **Sessions**.

- **Pause** stops Claude in every session there and starts nothing new, until you press **Go on**.
- **Show it** opens the session that waits for you.
- **Providers** lets you switch the server's **Default provider** between Claude and Antigravity, and **Sign in** or
  **Sign out** of each coding agent. Without any signed-in provider, no new session there can go on, so signing out of a
  provider with active sessions asks first.
- **Accounts** has **Sign in** and **Sign out** for GitHub and Azure DevOps.
- **Clone** puts another repository there. Write its address and press ↵.
- **Forget trust** stands on a repository whose settings load without asking. New sessions there ask again after it. On the
  server, `moonvane --remote-control trusted` and `forget` do the same.
- **Delete** takes a repository off the server, with its sessions' folders. It first says which commits, files and stashes are
  only there. **Delete it for good** deletes them too, and nothing brings them back.
- **Read them** under **Logs** shows what the service wrote last.
- **Update** gets the newest MoonVane for the server, when there is one, and the Claude Code that comes with it. It may ask for
  your password there. Sessions that work finish first, so leave that view open until it is done.

Sign in, Clone, Read them and Update open the server's own view, the same as `moonvane --remote-control` shows in a terminal
there. **Its view**, at the top of the page, opens it without one of them: press ⇥ on **Your server** in the list. ⇧⇥ goes
back to the settings and leaves the view as it is, and **Q** closes it.

## Limit what goes on without you

Under **Limits** on the same page you pick how much the server does:

- **Sessions at the same time.** One more that you start waits until another is idle, and its row says so. Each session
  takes a gigabyte of memory or two, and its tests more.
- **Go on without you for.** When no MoonVane, iPhone or terminal has looked at the server for so long, its sessions pause.
  They go on when you look.
- **Start nothing new at.** Once so much of Claude's 5-hour plan limit is used, a new Claude session waits until the limit
  starts over. Antigravity sessions aren't held back by Claude's limit.

What you write to a session yourself isn't held back. [The command's reference](../reference/server-command.md#limits) says
the rest, and there any number can be given.

## Use it from your iPhone

The server has the same page for your iPhone as MoonVane on this computer, with the server's own sessions. It works
while this computer is closed.

1. Put [Tailscale](https://tailscale.com/download/linux) on the server and on the iPhone, signed in with the same
   account. The server's name becomes public then, as [the iPhone page](use-it-from-your-iphone.md) says of a
   computer's.
2. In a terminal on the server, run `moonvane --remote-control pair`, or choose **Devices** and then **Pair an iPhone**
   in its menu. The first time it asks for your password.
3. Scan the code with the iPhone's camera, and go on as under [*Pair the
   phone*](use-it-from-your-iphone.md#pair-the-phone) from step 3. [The iPhone app](install-the-iphone-app.md) scans it
   too, and keeps the server beside your computers.

You can turn on notifications there, as [*Hear when something needs
you*](use-it-from-your-iphone.md#hear-when-something-needs-you) says. While MoonVane is connected to the server, the
phone hears of a session's question only once it has waited for a minute, since you may be answering it here.

When the server itself needs you, it puts a row of its own on top of **Needs you** and sends a notification at once
(such as `north needs you`):

- **The disk is nearly full** (below 5 GB free), with how much space is in the worktrees of sessions that have ended.
- **A provider is signed out** (Claude, Antigravity or both), naming which one is out when one of two expires and
  ignoring providers you haven't installed or used.
- **The server started again by itself** after MoonVane stopped on its own.

![The server's own alert row on top of Needs you on your iPhone](images/server-phone-list.png#gh-dark-mode-only)
![The server's own alert row on top of Needs you on your iPhone](images/server-phone-list-latte.png#gh-light-mode-only)

Tap the row to see the numbers and where to put it right in MoonVane under Settings › **Your server**. You can only read
it on the phone; **Put it away** removes the row, and it also goes away by itself once the problem is put right.

![The server alert page on your iPhone with details and Put it away](images/server-phone-card.png#gh-dark-mode-only)
![The server alert page on your iPhone with details and Put it away](images/server-phone-card-latte.png#gh-light-mode-only)

Under **Settings** in the server's view, **Alerts on your phone** turns **A session needs you** and **The server needs
you** on or off separately (`h` and `l`). `moonvane --remote-control alerts` does the same from a terminal.

**Devices** in the server's menu lists the phones, and ↵ twice on one shuts it out. `phones` and `unpair` do the same
from a script.

## What is yours to look after

MoonVane looks after its own service and sessions. They start with the server, so they also go on after a reboot. The rest of
the server is yours:

- **Its system.** Install its updates, and restart it when they ask for that. A restart cuts off what Claude is doing at that
  moment, so press **Pause** first and **Go on** after.
- **MoonVane and Claude Code there.** Nothing updates by itself. **Version** says when there is a newer one.
- **Room on its disk.** Each session has a folder of its own, which stays when the session ends. The server's view says how much
  is free, and **Delete** takes a repository away with those folders.
- **Work that is only there.** MoonVane makes no backup. What a session has pushed is safe, and the view says under each
  session what isn't.
- **The tools your projects need,** such as Node or Python. The sessions use what is in `/usr/local/bin` and `/usr/bin`, and
  have no admin rights to install more there.
- **Who gets in.** Whoever can use `sudo` there can read all that the sessions have, and use what the server is signed in to.
- **Its sign-ins.** They can run out. **Accounts** has **Sign in** for each, after **Sign out** when it still says that it is
  signed in.

## When MoonVane can't reach it

The rows say **Can't reach north** and since when, and the sessions go on there. MoonVane tries again by itself. The page
**Your server** says why:

| It says | Do this |
| --- | --- |
| Permission denied | Your key isn't on the server, or needs its passphrase. `ssh` in a terminal must work without a question. |
| Host key verification failed | Run `ssh` with the address in a terminal once, and answer whether you trust it. |
| Another MoonVane uses it now | One MoonVane has the server at a time. Go to this one's window to take it back. |
| Its MoonVane may be older or newer | Run `moonvane --remote-control update` on the server, and [get the newest build](get-a-newer-build.md) here. |

For anything else, run `moonvane --remote-control check` on the server. It says how each part is, and how to mend it. All the
words of the command are in [its reference](../reference/server-command.md).

**Disconnect** on the same page takes the sessions out of MoonVane. They go on there.
