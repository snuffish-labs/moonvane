# 0069. A plan written in MoonVane is a file of its own in `docs/plans/`, out of git

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

Run as phases ran only a plan file someone had already written. The New plan sheet writes one, so it has to be kept
somewhere that Run as phases finds, that Claude can read and tick in the session's folder, and that surprises nobody in
their next commit.

## Decision

- **Each plan is a new file, `docs/plans/<name>.md`,** in the folder the plan is for. Run as phases already lists that
  folder. `docs/plan.md` would hold only one plan, and is often the project's own.
- **MoonVane never writes over a file it didn't save.** A name that is taken gets `-2`, `-3` and so on. So does
  one that git still has in its index, and one an earlier plan ran under, since the new plan would go on with that run.
  The sheet writes over its own file only when a start failed and you try again.
- **Git doesn't see it,** as with handoffs ([0017](0017-handoffs-between-phases.md)): the file's own path goes into
  `.git/info/exclude`. Only that file and not the folder, since a project may keep plans it commits there. If the line
  can't be added, or a `!` rule in a `.gitignore` goes over it, nothing is saved and the sheet says why.
- **The plan is the same Markdown Run as phases reads,** not a format or a store of MoonVane's own, so it can be edited
  anywhere.
- **Outside git the plan is saved too.** The sheet then says that no handoff can bring the next phase, since handoffs need
  a repository.

## Consequences

- A plan stays on the machine it was written on. To share one, `git add -f` it.
- `.git/info/exclude` gets a line for each plan, which stays when the plan is deleted.
- A clone or another worktree of the repository doesn't have the plan.
