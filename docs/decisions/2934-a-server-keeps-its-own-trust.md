# 2934. A server keeps the trust you gave there, by repository

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

A session on your own server asked whether to load its repository's settings each time. Nothing there kept an answer, so the
card had no *Remember* ([#2921](https://github.com/snuffish-labs/moonvane/issues/2921)). Each session there gets a worktree of its
own, so a trust kept by folder would help no other session.

## Decision

- **The server's host keeps it,** in `sessions.json` beside its limits. It holds with no MoonVane connected, and for the
  next MoonVane that comes.
- **By repository, with the same fingerprint as on your computer**
  ([2450](2450-a-worktrees-remember-holds-for-its-repository.md)). A changed hook, permission or MCP server asks again.
- **The box is the one the card has for any worktree.** It says *Remember for shop-web and its worktrees*.
- **Apart from your computer's.** What you trust there says nothing of the server, nor the other way around.
- **`forget` takes it back,** and deleting the repository does too. Sessions that run keep what they loaded, and ask when they
  are started again.
- **The repository's row has it,** in Settings and in the server's own view, as Snuffish picked from three drawn directions. A
  list of its own would name the same repositories again.
- **Trusting newer settings leaves the older sessions alone.** One whose folder still has the settings you trusted before
  keeps that yes, so a restart at night doesn't leave it asking.

Not chosen:

- **MoonVane keeps it in its own settings and sends it along.** A session that is started on the server itself, or on a
  phone with the computer closed, would still ask.
- **A file that a session can't write.** A session's commands run as the same user as the host
  ([2871](2871-a-servers-sessions-go-on-with-nobody-there.md)), so they can change `sessions.json`. What that would gain them is a
  hook that runs as that user, which they can run already.

## Consequences

- Project settings can load on a server with nobody there, once you ticked *Remember* and while they are the same.
- The server's own view and the iPhone answer without *Remember*, so a trust that lasts is given in MoonVane's window.
