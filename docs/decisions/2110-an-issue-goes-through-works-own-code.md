# 2110. An issue on GitHub goes through Work's own code, known by its repository

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

Work was written for Azure DevOps: its rows, its panel, an item's page and Start with Claude all take a work item, named
by its organization and number. [2057](2057-both-places-share-one-list.md) says that issues on GitHub stand in the same
lists and are worked with in the same way. The two sources never import each other
([2054](2054-github-is-a-second-source.md)).

## Decision

- **An issue has a work item's shape.** `packages/github` gives its issues the fields the window reads, with
  `owner/repository` where a work item has its organization. No organization in Azure DevOps has a `/` in its name, so
  `isIssue` tells the two apart from the key alone, with no field that old keys on disk lack.
- **One function in main picks the source** (`bothItems` in `src/main/github/issues.ts`), and one file in the window
  knows what differs (`src/renderer/devops/host.ts`): the words GitHub has of its own, such as milestone and sub-issue,
  and what it has none of, such as sprints.
- **The status on GitHub gives the group.** Statuses are a public preview, and not every repository has them. Without
  one, an issue goes by the open pull requests that close it.
- **A mention and a failed run have the shapes of Azure DevOps' too.** What tells a new mention from an old one, and what
  asks Claude why a build failed, moved to `packages/pulls`, since both sources need the same answer. A mention in a pull
  request stands only in Needs you: *Threads* is a tab of Work, which holds no pull requests.

A shape that both sources map to was turned down: every view, test and file on disk would change for a second name of
the same fields. A view of its own for issues was turned down by 2057.

## Consequences

- The type of a key doesn't say where it lives; code that sends something must ask `isIssue` first.
- What waits to go out is two files, one per account: main holds a second `Outbox` from `packages/azure-devops` for issues
  (GH11), since a class that reads and sends either would need both sources.
- A team's mention doesn't count: it names everyone in the team, so it would wait for you after a teammate answered.
- A field GitHub has none of is null: acceptance criteria, hours left, severity.
- When GitHub changes the preview, only `packages/github/src/issues.ts` and `issue.ts` change.
