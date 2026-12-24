# 1601. A session can start in a worktree of its own, when you say so

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Snuffish wants to run several sessions in one repository without them sharing files and a branch (2026-12-24). Only a
coordinator's sessions ([0072](0072-worktrees-for-a-coordinators-sessions.md)) and those on a pull request get a
worktree. Any other session edits in the folder you pick, so two of them there write over each other's work.

Snuffish decided the frame: a choice on New session that is off by default, a setting per project that turns it on, and
a suggestion when another session works in the folder, which never switches by itself. Off stays the default because a
worktree lacks what isn't committed and what git ignores, and because the result ends up on another branch. This record
settles the rest.

## Decision

### The branch

- **It is named after your first message**: its first line as a slug, cut at a whole word within 28 characters, without
  a prefix. "Round the order total once, on the order" gives `round-the-order-total-once`. When the name is taken it
  gets `-2`, and a message without words for a name gives `new-work`.
- MoonVane doesn't ask for a name, since you often have none yet, and the window says where it comes from. `git branch
  -m` later is fine: MoonVane reads the branch from git.
- **It starts at the HEAD of the folder you picked**, as a coordinator's sessions do. Nothing is fetched, so it works
  offline, and the work goes on from what you see in the folder. The path line names the branch it starts from. Claude
  Code's own `--worktree` starts from the remote's default branch
  ([its docs](https://code.claude.com/docs/en/worktrees)), which would leave out commits you haven't pushed.
- When you picked a subfolder, the session starts in the same subfolder of the worktree.

### What doesn't come along

- **The window says it before Send**: the files not committed, by name, and what git ignores that is only in your folder,
  such as `.env` and `node_modules`.
- **MoonVane copies an ignored file only when the repository asks for it**, in a `.worktreeinclude` at its root. That is
  Claude Code's own file for this: a file is copied when it matches a pattern there and git ignores it. So no secret is
  copied that nobody named. A list of our own would say the same thing in a second place.
- **MoonVane never installs anything.** You can ask Claude to, in the message.

### While it works, and after

- **The row and the title bar say the repository and the branch**, as for a session a coordinator started. MoonVane reads
  from git's own files which repository a worktree belongs to, each time, and saves nothing of its own about it.
- **The work comes back by its branch**: a pull request or a push, as from any session, or `git merge` of the branch in
  your folder, which works without a push. `git switch` to it works only once Archive has removed the worktree, since git
  checks a branch out in one place at a time. MoonVane merges nothing into your folder.
- **Archive does what [0091](0091-an-archived-sessions-worktree-goes.md) says** for a coordinator's session: the worktree
  goes when nothing in it would be lost, the branch always stays, and History brings the worktree back.

### Where the choice applies

- **New worktree, Coordinate and Run in cloud exclude each other**, as places in one picker. A coordinator works in the repository's own folder and
  a cloud session in none of yours.
- **Run as phases runs in the folder itself**, also with the setting on. A new plan is saved there and not committed, so a
  worktree wouldn't have it. The menu says so.
- **Hand off, Review and Continue stay in the folder they are in.** They go on with work that is there.
- **New session in this folder means that very folder**, so in a worktree MoonVane made, the setting doesn't apply. You can
  still pick New worktree.
- **A session from a work item** goes through New session, so the choice and the setting apply.
- **The setting is MoonVane's own**, in its `settings.json`, kept by the repository's folder. Claude Code wouldn't know it
  in `.claude/settings.local.json`.
- **The suggestion counts sessions in the same checkout that are in a turn or wait for you.** An idle session, a read-only
  one, a queued one and a coordinator write nothing there.

### When there can't be one

A folder without git, a repository without a commit, and a submodule or a clone whose git folder is elsewhere (0072 says
why) can't have a worktree. The choice is off in the menu, with why beside it. Its key, or having the setting on, says so
too, and that the session works in the folder itself. When making the worktree fails after Send, the session doesn't start and the window
says why. It never starts in your folder instead, since you asked for the opposite.

## Consequences

- An archived session can leave a branch with no commits of its own. MoonVane never deletes a branch, so you do.
- Two sessions can still change the same lines. They meet when the branches do.
- Trust carries to a worktree's root only (0072). A session in a subfolder of one asks again whether to load the folder's
  settings.
- Every worktree of a project with packages needs its own install.
- A copied `.env` keeps its worktree at Archive when it differs from the one in your folder by then, whichever of the two
  changed. A copied folder that git ignores always keeps it, since 0091 doesn't compare folders.
- A session you started in a worktree of your own keeps working as before, and Archive leaves that worktree alone.
