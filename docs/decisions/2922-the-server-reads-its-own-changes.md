# 2922. The server reads its own changes, and MoonVane asks it for them

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

Review had nothing to show for a session on your own server (SV9,
[2869](2869-sessions-on-your-own-server.md)): it reads git in a folder on this computer. The plan was to get the changes with
`git fetch` over SSH, from a commit made of a copied index, which brings uncommitted work and leaves the folder alone.

The folders there belong to the user `moonvane`, which the one you sign in as isn't
([2889](2889-the-setup-makes-a-user-and-a-node-nobody-can-look-into.md)). Git over your SSH would need a way into them, and a
clone here to fetch into, which a repository that is only on the server doesn't have.

## Decision

- **The host does the reading.** It is the user that owns the folders, and it runs the same `Reviews` as MoonVane does here. So
  the scopes, what came in from main and a hunk taken back work the same, and one fix is for both.
- **MoonVane asks over the line it has.** One word, `review`, names the call and what it gets. Nothing is fetched, copied or
  pushed, and this computer needs no clone.
- **Only MoonVane's line can ask,** not the server's command, which has its own view of what is only there.
- **Where a review starts from is kept on the server,** in `review-points.json` beside its sessions, since the git trees it
  names are there. Your drafts and the files you viewed are kept here, as for any session.
- **What needs this computer is left out:** opening a file in the editor, *Since I looked*, which goes by what MoonVane counted
  while you were away, and the Reviews panel, whose skills run as a session beside the one they read.

Not chosen:

- **`git fetch` over SSH,** as planned. It would also be a second way to read the same things, and a fetch for each look.
- **Mounting the folder,** such as with SSHFS. It needs a program of its own on this computer, and git over it is slow.

## Consequences

- Review shows nothing while the server can't be reached, and says so.
- An older MoonVane on the server is asked nothing, and Review says to update it there.
- Your comments on a server's session are gone when MoonVane quits. Claude has them in its conversation.
- *Bring home*, the other half of SV9, needs commits on this computer and is a decision of its own.
