# 2054. GitHub is a second source, in a package of its own that signs in with the GitHub CLI

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

Snuffish wants to do for GitHub what MoonVane does for Azure DevOps: review pull requests, merge your own, and work from
issues ([#2041](https://github.com/snuffish-labs/moonvane/issues/2041)). [Decision 0007](0007-features-are-packages.md)
says a feature imports only core, and it and [decision 0027](0027-azure-devops-class-and-core-helpers.md) left a general
contract unwritten until something needed it twice. `packages/azure-devops` has about 12,700 lines, and much of it is
true of any pull request: first reads, drafts, clones, diffs and viewed files.

GitHub has three ways to sign in that fit an app without a server. The GitHub CLI has a sign-in already, which feedback
([0014](0014-feedback-goes-to-a-folder-and-an-issue.md)) and cloud sessions
([1546](1546-cloud-sessions-show-their-state-from-github.md)) use. A [fine-grained
token](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens)
reaches one owner's repositories and can't call the Checks API. A classic token does what the CLI's does, and MoonVane
would have to keep it.

## Decision

- **GitHub gets its own package,** `packages/github`, with one class and one sync process, as Azure DevOps has.
- **What is true of any pull request moves to a third package,** `packages/pulls`, which both import. This is the one
  exception to 0007's rule that a feature imports only core. The two sources never import each other.
- **The contract is what both sources do today,** and no more. Votes, policies and sprints stay Azure DevOps's own.
- **A pull request's key names its source.** One saved without a source is from Azure DevOps, so drafts, viewed marks and
  first reads from before are kept.
- **Main signs in with the GitHub CLI.** It asks `gh auth token` for a token for each sync and each send, and never
  writes it down. Without `gh`, Settings says what to install.
- **Sending follows [decision 0059](0059-devops-sends-only-from-a-sheet.md).** Nothing goes to GitHub without a press on
  a sheet that shows it, and no session gets a tool for it.

## Consequences

- The Azure DevOps package changes before anything on GitHub shows. Its tests keep their expectations.
- Someone without the GitHub CLI can't use GitHub in MoonVane. A token of your own can be added if someone needs it.
- GitHub Projects needs a right the CLI doesn't have until you add it, so sprints and boards stay Azure DevOps's.
- Not yet checked: which rights the CLI's sign-in has by default, and what a sync costs of GitHub's rate limit. GH2 finds
  out on a real account.
- How the two look together isn't decided here. Snuffish picks that from three directions.
