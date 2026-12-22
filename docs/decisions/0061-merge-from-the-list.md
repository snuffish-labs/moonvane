# 0061. A merge from MoonVane is asked first and sent once

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

The Pull requests view shows which of your own pull requests are ready to merge, but until now you had to open Azure
DevOps to merge one. Snuffish approved merging from the list in the
[build plan](https://claude.ai/artifact/5ZH5EaVjeiw3okqkLLjzBd) (PL12, issue
[#1155](https://github.com/snuffish-labs/moonvane/issues/1155)). A merge changes a branch other people use and can't be
taken back, only reverted. Azure DevOps answers before the merge is done, and its
[API page](https://learn.microsoft.com/en-us/rest/api/azure/devops/git/pull-requests/update) doesn't say that it checks
the commit it is sent.

## Decision

- **A dialog asks first.** It says what will happen, and only its Merge button sends. Squash and delete the branch are
  ticked. Closing the tasks is not, because it changes work items other people follow.
- **Only your own pull requests.** Main refuses any other, whatever the window asks.
- **The commit you saw is the one that merges.** Main reads the pull request and compares before it sends, and sends
  the commit along too. A push in between stops the merge.
- **Policies are never bypassed.** The request says so, even for someone who may.
- **One merge is sent once.** When no answer comes, MoonVane looks at the pull request and says what it finds. It never
  sends again by itself.
- **MoonVane waits for the outcome,** up to ten seconds. After that it says Azure DevOps is still merging. The pull
  request leaves the list with the sync after it is done.
- **Without squash it makes a merge commit.** Rebase and fast-forward aren't offered. A repository whose policy allows
  only those refuses the merge, and MoonVane shows the refusal.

## Consequences

- A merge takes one read more than it has to.
- A merge that stops after those ten seconds leaves the pull request in the list, without the reason.
- A push that lands between the read and the merge is stopped only if Azure DevOps checks the commit too.
- Closing tasks moves every linked work item to its next state, which Azure DevOps chooses. For some types that is
  Resolved, not Closed.
