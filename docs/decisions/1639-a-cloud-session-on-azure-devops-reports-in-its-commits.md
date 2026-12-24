# 1639. A cloud session on Azure DevOps clones it itself, and reports in its commits

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Snuffish wants Run in cloud for a repository on Azure DevOps ([#1629](https://github.com/snuffish-labs/moonvane/issues/1629)),
which [1546](1546-cloud-sessions-show-their-state-from-github.md) left out. claude.ai clones from GitHub alone, and the
documented link takes only GitHub repositories. A session's own commands can still reach another host, when its
environment has a token and its network allows the host.

A session on GitHub says that it asks you, or is done, in a comment on a draft pull request it opens itself. We offered
to choose for each session whether Claude may do that on Azure DevOps. Snuffish turned the choice down the same day: "I
don't want to choose between PRs or branches, I want to be able to do everything as I could when using the Claude app."

What we checked on 2026-12-24: from a claude.ai container with a token, git read the branches of a repository on Azure
DevOps, and its REST API answered. `dev.azure.com` is among the [hosts allowed by
default](https://code.claude.com/docs/en/cloud-environments). Not checked: a clone or a push signed in by a network
secret, and what claude.ai opens with when the link names no repository.

## Decision

**The task tells Claude where the code is and how to sign in, limits nothing, and asks it to report in commit
messages.**

- **Claude clones the repository itself,** from `dev.azure.com`, also when the folder's origin is on the older
  `visualstudio.com`: one host, so one token. The link names no repository.
- **The token stays in the claude.ai environment.** MoonVane neither has it nor asks for it. The task names both ways
  to keep it there, a network secret and an environment variable, and says never to print or save it.
- **There is no choice at start and no limit in the task.** Claude pushes its branch, and opens a pull request, comments
  or does anything else on Azure DevOps when you ask, in the task or in its chat, as in the Claude app. What it can do is
  what the token may do.
- **Asks you and Done come from the newest commit's message,** which ends with the line `MoonVane: asks you` or
  `MoonVane: done`. Git reads it with the sign-in the folder has. When there is nothing to commit, the commit is empty.

## Consequences

- The branch gets a commit or more that only says something. A squash merge drops them.
- The rule that you see everything before it goes to Azure DevOps holds for what MoonVane sends. In a cloud session it
  is up to what you tell Claude there and to the token's rights.
- With an environment variable, every command in the session can read the token. A network secret keeps it out of the
  session, though commands can still use it.
- A session that can't clone looks like one with no news. Its chat on claude.ai says why.
- We turned down opening a draft pull request in every session, since your team would see it before you had asked for
  one.
