# 2453. What a program wrote doesn't need you

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

Every new comment on your pull request counted as something that needs you, also when a program wrote it, such as a
coverage report that says the check passed. Such comments come with every push and ask nothing, so they hid the ones
people wrote. Asked on 2026-12-29 whether they should count, Snuffish picked *No, only people's comments*.

## Decision

- **Only what a person wrote counts.** A program's comment isn't in Needs you, the counts or the notifications. It stays
  on the pull request.
- **A person's answer to a program counts,** as any other comment.
- **A failed build still needs you.** It comes from the build itself, not from a comment.
- **Azure DevOps doesn't say who is a program,** so MoonVane reads it from the start of the account's descriptor: a build
  service (`svc`), a service of Azure DevOps (`s2s`) or an application (`aadsp`). GitHub says it of each author.

## Consequences

- A program that signs in as a person, with a person's token, still counts.
- A review by a program that does ask for something, such as one by Claude on GitHub, doesn't show in Needs you. You see it on
  the pull request.
