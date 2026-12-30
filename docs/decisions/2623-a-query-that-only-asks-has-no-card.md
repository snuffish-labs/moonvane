# 2623. A GraphQL query that only asks has no card

- **Status:** Accepted
- **Date:** 2026-12-30
- **Amends:** [0090](0090-a-coordinators-session-asks-before-it-sends.md), where any `gh api graphql` asked, and
  [2301](2301-always-covers-one-kind-of-call.md), where a command that names its repository was remembered as itself

## Context

A session that a coordinator started asked before every `gh api graphql`, also to read where a pull request stands in the
merge queue. GraphQL posts whatever it does, so the method says nothing. Always covered that one query word for word, with
its pull request's number in it, so the next one asked too. So did `gh pr merge 12 --repo` with the repository it works in
anyway.

## Decision

- **A query that stands whole in the command and names no mutation only reads,** so it goes as the permission mode says. The
  words `mutation` and `subscription` make it ask wherever they stand, also in a text it searches for: taking GraphQL
  apart to tell them from the operation is more to get wrong than one card is worth.
- **What can't be read asks as before:** a query from a file or a variable, a word the shell could make into more, and any
  option that isn't on a list.
- **`az devops invoke` gets when it is told no method,** so it asks only with a body, another method or an option that
  isn't on a list. `az rest` still always asks: with `--resource` it sends a token of the user's to any address.
- **Naming where a command runs anyway changes nothing.** `--repo` with the one repository that `gh` works in there, and
  `git -C` with the folder it runs in, are left out before the kind is told. Another repository or folder is still
  remembered as itself: a branch checked out elsewhere isn't this session's own.

## Consequences

- A session can read anything on GitHub that the user's own sign-in can, without a card. It already could with
  `gh api` on the REST API.
- A query built from a shell variable still asks. A number given as a variable of the query, `-F number="$n"`, doesn't.
