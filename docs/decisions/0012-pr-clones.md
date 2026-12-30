# 0012. Claude's first read of a teammate's PR runs in Klådler's own clone

- **Status:** Accepted
- **Date:** 2026-12-16
- **Amended by:** [0050. A teammate's pull request review is a read-only session](0050-review-is-a-read-only-session.md)
- **Amended by:** [2561. Claude's first read goes by the target branch's rules](2561-the-first-read-goes-by-the-target-branchs-rules.md)

## Context

M3 slice 2 has a read-only session read a teammate's pull request and write a summary and a suggested file order.
Claude reads best with the whole repository: it can search, follow imports and read tests. So the session needs the
PR's branch on disk somewhere. Three places were weighed: a clone Klådler keeps itself, the user's own checkout
(mapped per repository in Settings › Projects, with a worktree per PR), or no checkout at all (the diff and files
through a read-only tool).

## Decision

Snuffish picked Klådler's own clone (decision card, 2026-12-16).

- Klådler keeps one clone per repository in its profile, fetched with the Azure DevOps sign-in it already has (the
  token goes to git as a header for that one command, never into the clone's config), and checks out each PR's
  source commit in a worktree of its own.
- The first read's session runs there read-only. It never loads the branch's project settings (`.claude/`,
  `.mcp.json`): a teammate's hooks, MCP servers and allow rules are code from someone else, so no trust card is
  offered and nothing in the branch runs.

## Consequences

- No setup: any repository the inbox shows can get a first read.
- Disk: each repository is cloned once; worktrees go when their PR leaves the inbox.
- Teammates' branches never touch the user's own checkouts.
