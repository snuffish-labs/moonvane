# 2839. Claude looks at failed CI runs and at Dependabot's updates once a day

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

A test that fails by chance was only looked into when it stopped someone's pull request, mostly by running it again.
Dependabot's pull requests waited for a person. On 2026-12-31 Snuffish asked for a daily look at failed runs, and for
the same look to take care of Dependabot's pull requests, so that they never have to.

## Decision

Claude does both in one run each morning, as a scheduled task outside the repository.

- **Failed runs.** It reads the log of each run that failed since the day before, and of each that passed only when it
  was run again. A pull request's own fault stays with its author. For a test that failed by chance it looks for the cause at the
  first failure, where [AGENTS.md](../../AGENTS.md#when-a-test-you-didnt-touch-fails) asks others to only at the second.
- **Updates.** It merges a Dependabot pull request when the release notes hold no breaking change for us, the versions
  have been out for three days (a security fix needn't wait) and `check` is green. For Electron and TypeScript majors
  and the Agent SDK it also runs the built app. When an update needs changes in our code, it makes them in a pull
  request of its own.
- **What still waits for Snuffish:** an update that changes repository settings, CI's permissions or secrets, as
  everywhere else.

What we didn't pick:

- **Dependabot's pull requests merging by themselves when `check` is green.** Nobody would read the release notes, and
  a version published an hour ago by someone who took over a package would go straight in.
- **Running failed tests again automatically.** The failure would go away and its cause would stay.

## Consequences

- An update can wait up to three days longer than it did.
- The task lives outside the repository, so without it nothing here looks at failed runs or updates by itself.
