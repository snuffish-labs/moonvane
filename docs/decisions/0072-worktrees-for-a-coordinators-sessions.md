# 0072. A coordinator's sessions work in worktrees in the profile, which inherit their repository's trust

- **Status:** Accepted
- **Date:** 2026-12-23
- **Amended by:** [2450. Remember in a worktree holds for its whole repository](2450-a-worktrees-remember-holds-for-its-repository.md)

## Context

A coordinator ([0071](0071-a-coordinator-is-a-session-without-file-tools.md)) proposes sessions that work side by side
in one repository, so each needs a folder and a branch of its own. MoonVane made worktrees only for pull requests, in
clones it owns ([0012](0012-pr-clones.md), [0023](0023-fixes-on-your-own-pr.md)).

A session in a new folder asks whether to load the folder's settings, and "Remember for this folder" is kept by path
([0011](0011-remembered-trust.md)). Three worktrees would ask three times about files the user has trusted already, each
time a coordinator starts sessions.

## Decision

### Where they live

- MoonVane makes each worktree of your own repository in the profile, as
  `worktrees/<repository folder name>-<8 hex of its path's SHA-256>/<branch, "/" as "-">`. Beside your checkout they would
  fill a folder you keep yourself, and inside it every tool that walks the tree would find them.
- Each gets a new branch at the HEAD of the coordinator's folder. Nothing is fetched, and the branch follows none,
  whatever `branch.autoSetupMerge` says, so a push can't go to the branch it started from.
- All sessions of a start are checked before anything is made, and one that can't have its worktree stops them all. When
  git fails halfway, as on a full disk, or the coordinator is archived or MoonVane quits meanwhile, MoonVane removes the
  worktrees and branches it made for that start: nothing ran in them, and left behind they would make the same start
  fail again.
- The branch is made in a command of its own, before the worktree. Then MoonVane knows that the branch is its own to
  take back, and never deletes one you made a moment earlier.
- The hooks in the repository's hooks folder and its `core.fsmonitor` command don't run: they would run where nobody sees
  what they do, or that they hang. This is no wall against a session that can write `.git/config`. Checkout filters named
  there do run, since Git LFS is one and the worktree would have the wrong files without them. Git 2.54 and later are said
  to run hooks named there too, which isn't checked. Whoever can write that file already gets a command run by the next
  git command you type.
- A submodule, or a clone whose git folder is elsewhere, is refused. Its worktrees name that git folder as their
  repository, so MoonVane couldn't tell that they belong to the folder you trusted.

### Why trust carries to them

- A session in such a worktree skips the trust card when its repository's folder is remembered as trusted and what the
  worktree loads has the remembered fingerprint. The user's yes was about those files, and these are the same files.
- Main says only that MoonVane made the worktree, and of which repository (`worktreeRepository`). It reads that at each
  start from where the folder is, links followed, and from git's own files, which must list it as that repository's.
- The session's own process compares the settings, as 0011 has it (`worktreeFingerprint`). A file the worktree takes from
  the main checkout, such as `.claude/settings.local.json`, counts under its name there. A file from any other folder
  counts under its whole path, so it never matches.
- The chat says so each time, as for a remembered folder.

A worktree you made yourself asks as before. Nothing but its files tells it apart from one somebody else set up.

## Consequences

- A session can load a repository's hooks, MCP servers and permissions in a folder that never showed a trust card.
- It still asks when anything differs: a branch whose settings files changed, uncommitted settings, an ignored
  `CLAUDE.local.md` or `.mcp.json` the worktree lacks, or a `CLAUDE.md` in the folder above the repository. Some of
  those load less than what was trusted. Asking is the safe answer, and it keeps the rule to one comparison.
- What 0011 leaves out of the fingerprint stays out: the text of `CLAUDE.md`, skills, agents and commands, and the
  scripts a hook runs, come from the worktree's branch.
- Forget in Settings › Permissions covers the worktrees too, from each one's next start.
- A crash, or a quit that takes too long, while worktrees are made leaves them in the profile, and the next start of the
  same branch says that the branch is there already.
- A repository that sets itself up in a `post-checkout` hook gets worktrees without that.
