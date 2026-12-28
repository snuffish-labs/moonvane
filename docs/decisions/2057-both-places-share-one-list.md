# 2057. Azure DevOps and GitHub share one list, and the repository is what tells rows apart

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

GitHub comes in beside Azure DevOps ([2054](2054-github-is-a-second-source.md)). Someone who works in both has pull
requests and work items in two places, and may have many repositories on GitHub that they don't work in. Snuffish picked
three times from three drawn directions, and said why: "If a repo is on DevOps or GitHub should not matter, it's still
an git repo", and "There could be an 'indication' where it lives, but it should not matter how I work with it".

## Decision

- **One list.** Pull requests, Work and Needs you each hold both places, in the order of what needs you. DevOps is
  renamed Work. A switch between the two, and a place in the sidebar for each, were turned down.
- **The repository stands on every row,** in bold under the whole title, so rows have two lines. A section for each
  repository, and a coloured mark, were turned down. A press on a repository over the list shows only that one.
  Its rows then leave its name out, since the pressed one says it (Snuffish, 2026-12-28).
- **Where it lives is one small word** on the open item, GitHub ↗ or Azure DevOps ↗, which opens it there.
- **You choose which GitHub repositories are tracked,** by finding and ticking them in Settings › Accounts. Only those
  are read. Tracking all of an owner's, or what you were active in, was turned down.

## Consequences

- Pull requests loses the one-line rows of [decision 1710](1710-the-picked-pull-request-stands-beside-the-list.md), so
  fewer fit in the window. That holds for Azure DevOps too, also without GitHub.
- A new repository doesn't show until you tick it.
- An Azure DevOps work item belongs to a project and not a repository, so its row names the team.
