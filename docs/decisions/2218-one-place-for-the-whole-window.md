# 2218. One pick narrows every list to a repository or project

- **Status:** Accepted; the pills over My work and Pull requests went in [2243](2243-only-the-title-bar-picks-the-place.md);
  the sidebar's workspaces follow the pick since [2500](2500-the-workspaces-fold-for-the-place.md);
  moved to the title bar's right end across every view in [3057](3057-place-switch-at-titlebar-end.md)
- **Date:** 2026-12-28

## Context

My work and Pull requests had a pill for each repository over the list; Threads, *All items*, Needs you and History had
none. Snuffish asked for the filter everywhere, and picked from
[three drawn directions](https://claude.ai/artifact/E25zKfdwGCWbCXRR87nuWB): the same pills over every list (A,
recommended), one switch in the title bar for the whole window (B), or a menu on each view's name (C). Snuffish picked B
on 2026-12-28 ([#2206](https://github.com/snuffish-labs/moonvane/issues/2206)).

## Decision

- **One switch, one pick.** A button in the title bar (⇧F) names the place that shows, or *Everywhere*. The pick holds
  in every list at once and after a restart. The pills over My work and Pull requests stay, and make the same pick.
- **A place is what holds the work together:** a repository on GitHub, a project in Azure DevOps with all its
  repositories, or a folder's repository that is on neither. Work items belong to a project and pull requests to a
  repository, so only the project can stand for both.
- **A folder's place comes from its `origin`,** not its name. Two repositories of the same name are two places, and a
  clone in a folder of another name is the same one.
- **In Pull requests a project shows all its repositories,** and a press on one narrows to it.
- **Sprint isn't narrowed.** It is one team's, in one project. The menu that follows another team stands there alone.
- **Needs you says what it leaves out:** how many wait in other places, with a way to them. ⌘J walks what waits in the
  place. What you open from outside it, by a notification or the palette, shows every place again.
- **History has the pick in place of *This project*,** which followed the session shown last and so changed by itself.
- **The counts in the sidebar stay whole,** so narrowing never hides that something waits. The tabs of Work count what
  the list has.

## Consequences

- A pick made in one view empties another where the place has nothing. The view says so, with a way back to all.
- *All items* asks only the service where the place is. A project other than the followed team's isn't looked in, and
  the view says that.
- The switch isn't there while everything is in one place, or in a view that it doesn't narrow.
