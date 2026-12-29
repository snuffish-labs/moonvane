# 2325. Always is kept by repository, encrypted, until you remove it

- **Status:** Accepted
- **Date:** 2026-12-29
- **Builds on:** [2301](2301-always-covers-one-kind-of-call.md), which says what one Always covers

## Context

Always on an approval card held for one session. Snuffish, 2026-12-28: "I want it to last for any future sessions too."

What a session may do without asking is worth writing for the session itself. In Auto a command can change most files in
your home folder, MoonVane's profile included, and nobody sees a card.

## Decision

- **It counts in the repository you pressed it in,** in all its worktrees, until you remove it. A push you allowed in
  one repository says nothing of another. In a session that works in a folder of a repository, it counts in that folder:
  "edits in the session's folder" would be all files at the root. The card then says "in this folder". Your own pull
  requests in a repository are one place, apart from your checkout of it.
- **A worktree counts as its repository's only when the repository has it too.** A folder's `.git` can name any
  repository, and a session can write one.
- **Main keeps it in `always.json`, encrypted with the system's keychain,** and reads nothing else there. On Linux
  Electron also decrypts what a key that anybody knows encrypted, which a session could write, so MoonVane refuses that.
- **Without a keychain it counts until you quit,** and the card says so. That goes by what Electron encrypts with: on a
  desktop whose password store doesn't answer, it names the store and uses the known key.
- **A file that can't be read allows nothing.** MoonVane says so, asks again for each, and leaves the file as it is.
- **Settings › Permissions lists it by repository.** Remove counts from the next call on, in running sessions too.
- **Claude Code's settings stay as they are.** A rule there would also count in a terminal, and `git push *` covers more than
  the card said.

## Consequences

- Only a press on the card adds one. A phone, a coordinator and a file in the repository can't.
- A repository that moves to another folder starts anew. So does a worktree you moved without `git worktree move`.
- A session in Auto that writes in another repository's `.git` too can still pass for a worktree of it. It could already
  change that repository's files.
- On Linux any program of yours can ask the password store for the key, so a session set on it could still forge the file.
  It would need to go out of its way. On a Mac the keychain asks you first.
- A session that kept a copy of the file could put back an Always you removed. That gives it nothing you hadn't allowed
  before.
