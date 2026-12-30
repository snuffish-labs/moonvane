# 2435. Pipelines show how each one went last

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

MoonVane showed a build only when it failed on your own branch or checked your own pull request. Snuffish asked to see the
CI pipelines ([#2411](https://github.com/snuffish-labs/moonvane/issues/2411)), and picked a tab in Work together with a
short list under the title bar. A busy repository has hundreds of runs a day, on two hosts that are read in different ways,
so the list has to leave most of them out.

## Decision

- **By how they stand, not by when they ran.** The list has what goes on now, and the last run of each pipeline on each
  branch. A failure leaves once a later run passes. A cancelled or skipped run says nothing of the code, so it changes
  nothing, and a merge queue counts as one branch.
- **Everyone's runs.** What fails on `main` matters to you whoever pushed it.
- **It only reads.** Nothing in MoonVane starts, cancels or repeats a run. That goes to the Ideas in the plan.
- **Needs you stays as it was:** only a build that failed on a branch of yours goes there.
- **The window asks, and main answers.** Every minute, since the title bar shows in each view, and every 15 seconds while
  you look and a run goes on. While the window is hidden main asks nobody. On GitHub an unchanged answer doesn't count
  against the limit; Azure DevOps is left alone when it asks for it.
- **Claude reads a log only when you ask,** and never of a repository that Settings › Accounts keeps from it. A pipeline in
  Azure DevOps can build a repository from elsewhere, which Settings can't name, so Claude is kept from those too.
- **The short list has no log.** It leads to the tab, so there is one place to read a run.
- **W is *Why did it fail?*** in Pipelines. Elsewhere in Work it shows the changes that wait to be sent, and no change is
  about a run.

What we didn't pick:

- **A list by time,** as both hosts have. A failure on `main` drops out of sight after an hour of other runs.
- **Reading them with the sync,** every 5 minutes. A run is often over by then.

## Consequences

- A pipeline that failed on a branch nobody works on any more stays in *Failed last* until its runs are too old to be
  read: the last 50 of a repository or project, and the last 50 on its main branches. A project in Azure DevOps with more
  than 50 also has its last 50 of pull requests and the last 5 of each pipeline read
  ([#2524](https://github.com/snuffish-labs/moonvane/issues/2524)), so that one busy pipeline doesn't hide the others.
- The title bar's count can be of failures you don't care about. The place in the title bar narrows it.
