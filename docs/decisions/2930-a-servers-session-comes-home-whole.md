# 2930. A server's session comes home whole, over the line MoonVane has

- **Status:** Accepted
- **Date:** 2027-01-01

## Context

A session on your own server should be able to go on here (SV9, [2869](2869-sessions-on-your-own-server.md)). *Bring home* of a
cloud session makes a worktree of what GitHub has, and a new session that reads it. A session of your own server has more: its
conversation is in files MoonVane can read, and often its work isn't committed. Snuffish picked *A · Pick where it runs* on
2027-01-01 ([#2865](https://github.com/snuffish-labs/moonvane/issues/2865)): a menu where the title bar says the place.

Claude Code keeps a conversation as a file in a folder named after the one the session works in, and every entry names that
folder. A copy of it in the folder named after another, with that name changed in its entries, resumes there.

## Decision

- **The session itself comes, not its branch alone.** The server packs the commits that origin's main line lacks as a git
  bundle, what isn't committed as one more commit, and the conversation with what Claude Code and MoonVane keep beside it. Here
  the files are as they were: changed, and not committed.
- **Over the line MoonVane has,** in parts of a megabyte, as Review is ([2922](2922-the-server-reads-its-own-changes.md)). You
  sign in as another user than the one that owns the folders, so git over SSH would need a way into them.
- **Into a worktree of your own clone,** which MoonVane finds among the folders you worked in. It never clones one for you. The
  branch keeps its name, or gets a number after it when your clone has that one.
- **Claude is stopped for it,** since a copy of what still changes is a copy of nothing. While Claude works you are asked
  first, with the words of Archive. At home it is told to go on.
- **It ends on the server last,** once all of it is here. Did it do more there in between, it stays, and what came is taken
  away. When the line is cut just as it ends, nobody knows whether it did. Then it goes on here: twice is better than nowhere.
- **When it can't come, Claude goes on there.** It was stopped only for the move, so the server tells it to go on, also when the
  line went.
- **What you wrote for it comes along.** It keeps the link that MoonVane keeps such things by: what is in its message box, the
  messages that wait, and the comments of your review.
- **Claude is told where it is now.** It gets one message of MoonVane's, with the new folder and what didn't come. The chat
  shows a line in its place.

Not chosen:

- **Push, and bring home what GitHub has.** It would push what you may not want pushed, and lose the conversation.
- **Leave it on the server and go on with a copy.** Two sessions would then work on one branch.

## Consequences

- What git ignores stays on the server, such as installed dependencies. So does what was staged, as a mark: the files come, and
  nothing is staged.
- A rewind of the files to before it came home isn't possible, since Claude Code's copies of them are for the other folder.
- The folder on the server stays, as after *Stop on north*, until you delete the repository there.
- It takes how Claude Code names its folders and writes its entries, which it doesn't promise to keep. The worst that can come of
  a change is that the session doesn't find its conversation here. Its folder and its conversation are still on the server.
- A copy of its conversation that is here from an earlier try is set aside under another name, never deleted.
- There is no way back to the server yet, so a session here has no such menu.
