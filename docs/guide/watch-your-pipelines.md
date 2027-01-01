# Watch your pipelines

See what your pipelines run on GitHub and in Azure DevOps, whoever started them, read the log of a step that failed,
and re-run, cancel or start a pipeline by hand without a browser.

You need an [Azure DevOps sign-in](see-your-work-in-azure-devops.md#sign-in) that may read builds (and queue or stop
them to act on runs), or [repositories you track on GitHub](work-with-github.md#connect-it).

## See how they do from anywhere

Once a pipeline has run, the title bar says how many failed last and how many run now, in every view. Press ⇧I or click it
for a short list:

![The short list under the title bar: three runs that go on with how many of their jobs are done, and two that failed last with the step each failed in](images/pipelines-short.png#gh-dark-mode-only)
![The short list under the title bar: three runs that go on with how many of their jobs are done, and two that failed last with the step each failed in](images/pipelines-short-latte.png#gh-light-mode-only)

J and K step through it. Press ↵ to open a run with its log, or A for all of them.

## Find a run

Open Work (⇧⌘D) and press ⇥ until **Pipelines** shows, or click it.

![The Pipelines tab in Work: what runs now, what failed last and what passed last, and beside the list the picked run with its jobs, the steps of the one that failed and that step's log](images/pipelines.png#gh-dark-mode-only)
![The Pipelines tab in Work: what runs now, what failed last and what passed last, and beside the list the picked run with its jobs, the steps of the one that failed and that step's log](images/pipelines-latte.png#gh-light-mode-only)

- **Running now** has what goes on and what waits to start. A run's ring fills as its jobs end.
- **Failed last** and **Passed last** have how each pipeline went last on each branch, so a failure leaves once a later run
  passes. A main branch that fails comes first.
- A pipeline that passed last over 30 days ago is on one line at the end of **Passed last**. Press ↵ on the line, or click
  it, to see them.

A build that Azure DevOps has no commit message for is called after its pipeline, with its number under it.

**Took** leaves out the time a build in Azure DevOps stood still for an approval or a check.

To see one repository or project alone, press ⇧F and pick it.

While you look and a run goes on, the list is read every 15 seconds, and otherwise every minute.

## Find out why one failed

1. Pick the run with J and K, or click it. The step it failed in is open beside the list, with its log.
2. Press a job to see its steps, and a step to read its log.
3. Press ↵ for the run on a page of its own, with all of the log that MoonVane keeps. In a wide window the log
   stands to the right of the jobs. Esc goes back.
4. Press W to have Claude say why it failed, from the log.
5. Press S to start a session that fixes it, in the repository's folder on your computer. It gets the log and the branch.
   When MoonVane doesn't know the folder, New session opens with the same filled in, for you to pick it.

O opens the run where it ran. Where Settings › Accounts keeps Claude from a repository's code, W and S are away and you still
see the log.

## Act on a pipeline

Every action opens a confirmation sheet first, so nothing leaves MoonVane without you.

- **Re-run a failed run.** Pick the run and press R, press **Re-run…** in its panel, or right-click its row and choose
  **Re-run…**. Choose whether to re-run failed jobs only or all jobs, then confirm.
- **Cancel an active run.** Pick a queued or running run and press X, press **Cancel run…** in its panel, or right-click
  its row and choose **Cancel run…**, then confirm.
- **Start a pipeline by hand.** Press N or **Run pipeline…** beside the list's heading, pick the pipeline, enter the
  branch and any inputs it asks for, then press **Run pipeline**. On GitHub, only active workflows with
  `workflow_dispatch` appear.

## What isn't there

- **Classic release pipelines** in Azure DevOps.
- **The log of a job that still runs on GitHub.** GitHub gives it when the job ends.

A build that failed on a branch of yours also shows in [Needs you](answer-from-needs-you.md). The others don't.

## When it can't be read

The last read stays, with a line over the list that says why. When Azure DevOps says that you may not see the builds, make a
personal access token with **Build (Read)** and [sign in](see-your-work-in-azure-devops.md#sign-in) with it.
