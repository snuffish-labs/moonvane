# 2599. Trust looks through a folder outside git too

- **Status:** Accepted
- **Date:** 2026-12-30
- **Amends:** [2538. Trust covers the skills in subfolders that can run something](2538-trust-covers-skills-in-subfolders.md)
- **Amended by:** [2747. Trust looks behind links out of a repository](2747-trust-looks-behind-links-out-of-a-repository.md)

## Context

2538 finds the skills below a session's folder with git, so a folder that isn't in a repository, such as one that holds
several, wasn't searched ([#2537](https://github.com/snuffish-labs/moonvane/issues/2537)). A hook in `shop-web/.claude/skills`
wasn't on the card of a session started above `shop-web`, and ran once Claude used the skill. Claude Code 2.1.358, run in
such a folder, took skills from every folder below, through links too. It also took those that a repository inside
ignores, `node_modules` among them, which it leaves out when the session starts in a repository.

## Decision

- **MoonVane goes through the folders itself**, hidden and ignored ones too. Asking git for each repository inside would
  miss what they ignore, and Claude Code doesn't.
- **Nearest first, and at most 10,000 folders.** The session waits for the search. When there are more, the card shows what
  was found, says that the rest wasn't searched, and that Claude Code may still load it.
- **Not the whole home folder.** That is most of a disk, and macOS asks before a program may look in Documents or
  Downloads. The card says this too. It goes for the folders above home as well.
- **Not `node_modules`.** It holds most of the folders in many projects. A package can already run what it wants when it is
  installed, so a hook in one adds little.

What we didn't pick: only the repositories right inside the folder. It is quicker, but misses `clients/shop-web`.

## Consequences

- A remembered folder outside git asks once more when it has such a skill, has more than 10,000 folders, or is the home
  folder.
- A hook that a package in `node_modules` brings isn't on the card. Neither is one in a folder that wasn't searched.
- A search of 10,000 folders takes about a fifth of a second, and a start does a few.
