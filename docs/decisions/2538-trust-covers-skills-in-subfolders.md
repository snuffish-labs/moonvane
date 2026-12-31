# 2538. Trust covers the skills in subfolders that can run something

- **Status:** Accepted
- **Date:** 2026-12-30
- **Amends:** [2501. Trust covers what a skill, an agent or a command can run](2501-trust-covers-what-a-skill-can-run.md)
- **Amended by:** [2599. Trust looks through a folder outside git too](2599-trust-looks-through-a-folder-outside-git.md),
  [2747. Trust looks behind links out of a repository](2747-trust-looks-behind-links-out-of-a-repository.md)

## Context

2501 covered the skills of the folder a session starts in and of those above it. Claude Code also loads
`packages/web/.claude/skills` once it works with a file in `packages/web`, and a hook in such a skill runs without having
been on the card ([#2502](https://github.com/snuffish-labs/moonvane/issues/2502)). Claude Code 2.1.358, run in a repository
made for it, took skills from any depth, through links and from repositories inside that one. It left out what git ignores
unless it was committed, agents and commands in subfolders, and folders beside the one it started in.

## Decision

- **The card and the fingerprint cover the skills below the session's folder that run or allow something.** One that does
  neither isn't listed and changes nothing, so a remembered folder without any keeps its answer.
- **Git lists them.** What git ignores, such as `node_modules`, is then left out as Claude Code leaves it out, and git is
  quicker than going through every folder.
- **When git can't answer, the card says so**, and the fingerprint is another one than with an answer, so it asks again.

## Consequences

- A remembered folder with such a skill asks once more after the update.
- A start runs git a few times more: about 40 ms each in MoonVane's own repository.
- A folder that isn't in a git repository isn't searched ([#2537](https://github.com/snuffish-labs/moonvane/issues/2537)).
