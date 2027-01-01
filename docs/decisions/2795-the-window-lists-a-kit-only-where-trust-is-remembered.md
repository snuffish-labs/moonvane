# 2795. The window lists a project's kit only where trust is remembered

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amended by:** [2933. Trust holds over the first template MoonVane saves in a folder](2933-trust-holds-over-the-first-template-moonvane-saves.md),
  [2941. A worktree's templates are read by its own trust, beside its repository's](2941-a-worktrees-templates-are-read-by-its-own-trust.md)

## Context

The library for templates ([#2773](https://github.com/snuffish-labs/moonvane/issues/2773)) lists templates in the
window, outside any session ([#2776](https://github.com/snuffish-labs/moonvane/issues/2776)). Until now only a session
host read a kit, after its trust card: nothing is read from a folder the user hasn't trusted. A session knows more
ways to be trusted than main can check without a session: a yes on its own card, a plan's trust, a pull request's.
Main also had to know which projects have a shelf to show.

## Decision

- **The projects are the folders Claude Code worked in,** newest first, at most 30, as Settings › Projects lists them. A
  session in a worktree MoonVane made counts for its repository.
- **Main reads a kit only where the trust is remembered for good.** `trustedFolders` has to hold the fingerprint the
  folder's project settings have now, for the folder itself or for it and its worktrees. That is what a new session
  there would start with and not ask.
- **Any other kit lists as not trusted, with none of its files read:** no names, no count. The window can say so.
- **A folder without a kit lists as an empty shelf.** There is nothing to read there, and so nothing to trust.
- **Reading one template goes by the same rule,** and only in a folder main handed out.

What we didn't pick:

- **Counting a yes on an open session's card.** The first template a session saves changes what the folder's settings
  load, so that yes no longer holds either, and main would need each session's answer.
- **Reading names without trust.** A name and what a template is for are text from the folder.
- **Only the folder of the session in front.** The Library is a view of its own, not a session's.

## Consequences

- Saving the first template of a project makes its shelf read as not trusted: the kit is new, so the fingerprint is.
  A new session there asks once more, and Remember on that card brings the shelf back. The window has no way yet to
  give that trust itself.
- A folder you trusted on a card without Remember doesn't list its kit in the window, though its session reads it.
- A kit in a folder you never ran Claude Code in doesn't list.
