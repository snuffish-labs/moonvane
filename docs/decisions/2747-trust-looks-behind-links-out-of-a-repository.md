# 2747. Trust looks behind links out of a repository

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [2538. Trust covers the skills in subfolders that can run something](2538-trust-covers-skills-in-subfolders.md),
  [2599. Trust looks through a folder outside git too](2599-trust-looks-through-a-folder-outside-git.md)

## Context

2538 finds the skills below a session's folder with git, and git lists a link as one file. So with `web/shared` a link to
`../../lib`, a hook in `lib/.claude/skills` wasn't on the card
([#2546](https://github.com/snuffish-labs/moonvane/issues/2546)). Claude Code 2.1.358, run in such a repository, loaded the
skill once Claude read a file in `web/shared`. Behind the link it took skills from any depth, through further links, and
from what a repository there ignores. It left out a link that git ignores, and one to a folder of the repository that git
ignores.

## Decision

- **MoonVane goes through the folders behind each link that git lists**, committed or not, when the link leads out of the
  folder the session starts in. A folder inside is already found where it is.
- **With the limits of [2599](2599-trust-looks-through-a-folder-outside-git.md):** at most 10,000 folders for all links
  together, not `node_modules`, and not the whole home folder. The card says when it left something out. Outside git the
  folders behind links come last, so a big one can't push the session's own off the card.
- **A link to a folder above is followed too**, but not back into the session's folder. This and the home folder behind a
  link go for a folder outside git as well.

What we didn't pick: only the linked folder's own skills. It is quicker, but Claude Code loads the deeper ones as well.

## Consequences

- A remembered repository with such a skill, or a link to the home folder or to more than 10,000 folders, asks once more.
- When a session starts in a subfolder with a link to another part of its repository, the card can list a skill there that
  git ignores, which Claude Code leaves out.
