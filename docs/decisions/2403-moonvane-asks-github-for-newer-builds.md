# 2403. MoonVane asks GitHub for newer builds, and downloads none

- **Status:** Accepted; superseded in part by [2850](2850-the-newer-build-notice-follows-releases.md)
- **Date:** 2026-12-29
- **Superseded in part by:** [2850](2850-the-newer-build-notice-follows-releases.md) (it follows releases, not Package runs)

## Context

A new version is an artifact of the Package workflow, which you had to look for yourself. Electron's updater needs a
signed app on macOS and doesn't cover Linux, and there is no auto-update ([decision 0003](0003-tech-stack.md)). Snuffish
picked a notice at the foot of the sidebar on 2026-12-29
([#2377](https://github.com/snuffish-labs/moonvane/issues/2377)).

## Decision

- **A packaged MoonVane asks GitHub at launch and every hour** for the newest Package run on `main` that passed, and how
  it differs from its own commit. One started from a checkout asks nothing: `git pull` updates that.
- **It asks without a sign-in.** The repository is public, so no token is used, and the questions hold nothing but the
  commit this build is from. GitHub allows 60 questions an hour for an address, and a look has at most three.
- **It downloads nothing.** Get it opens the run's page in your browser. GitHub gives an artifact only to someone who is
  signed in there, so MoonVane would need a token to fetch it.
- **It speaks only of a build you can move on to:** one that has every change yours has, and whose files GitHub still
  keeps (14 days).
- **A look that fails is only in the log.** Without a network every look fails, and nothing you do depends on it.

There is no setting to turn it off. *Not this one* puts a build away, and the notice comes back with the next.

## Consequences

- `main` gets many builds a day, so the notice is often there. If that wears on you, it can wait for a number of changes
  or days instead.
- GitHub sees the address of each computer that runs a packaged MoonVane, once an hour.
- A build made on a branch hears of nothing, even when `main` has moved on.
