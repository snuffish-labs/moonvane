# 2715. A review and its skill's session stand under their pull request's branch

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

In the workspaces [grouped by project](2470-workspaces-under-their-repository.md), two sessions about one pull request stood
apart, and neither where you look for it. The review stood over all projects without a word why: Claude's last answer in
its chat ended in a question, which counts as needing you, while its row says only how far the review is. The session of a
[review skill](2653-a-review-skill-runs-in-your-own-folder.md) runs in your own folder, so it stood under the branch you
happened to have out there. Snuffish asked for both to stand with the pull request's repository and branch.

## Decision

- **A review skill's session is where its pull request is:** in that repository, on that branch, and under one heading
  with the pull request's review, or your session on it, while that is open.
- **Your folder's uncommitted files aren't counted there,** when it has another branch out: they aren't that branch's.
- **A question in a review's chat doesn't take it out of its project.** The review is yours to go on with, and the question
  stays in Needs you ([0064](0064-chat-questions-by-a-plain-rule.md)). A push that waits for you still puts it on top,
  since its row says so.

## Consequences

- The row of a review skill's session no longer says, when grouped, which branch your folder is on. Not grouped, it does.
- In a list that isn't grouped, a review with such a question keeps its place too.
- An ordinary session whose chat ends in a question still stands over all projects, though its row says only Idle.
