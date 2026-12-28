# 2178. Trust in your own pull requests is remembered by repository

- **Status:** Accepted
- **Date:** 2026-12-28
- **Amends:** [0011. "Remember for this folder" holds to a fingerprint of what the folder can run](0011-remembered-trust.md)

## Context

Each of your own pull requests has a clone of its own. *Remember for this folder* on one held for that clone, so the next
pull request in the same repository asked again, about the same settings, with the box you had ticked gone
([#2138](https://github.com/snuffish-labs/moonvane/issues/2138)). The question also stood in the chat, behind the page
that was open.

## Decision

Part of the direction Snuffish picked on 2026-12-28
([the drawing](https://claude.ai/artifact/R63MJT86437UF8BxYpWKvC)).

- **Remember counts for the repository.** The box says *Remember for web-shop*, and the answer holds in every pull request
  of yours there. It is kept under the organization, the repository's id and its name.
- **It holds to the same fingerprint.** A branch that changes a hook, a permission or an MCP server, or adds or removes a
  project file, asks again. So does another repository with the same settings.
- **Each settings you trusted stays trusted.** Two open pull requests can have other settings, so remembering one doesn't
  forget the other. Going back to settings you trusted before asks nothing. A folder still keeps only the last.
- **A teammate's pull request is not covered.** Its session loads none of the repository's settings, as before.
- **The page asks.** The question stands over the tabs of the pull request, and in the chat and Needs you as before.

## Consequences

- A script a hook runs can change on a branch while the hook's line stays the same, and that asks nothing. That is so for a
  remembered folder and its worktrees too.
- What was remembered for one pull request's clone still holds for that one.
- Settings › Permissions lists it as *Your pull requests in web-shop*, with Forget.
