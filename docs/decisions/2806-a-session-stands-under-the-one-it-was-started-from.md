# 2806. A session stands under the one it was started from

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [2456. A coordinator's workspace is for its own sessions](2456-a-coordinators-workspace-is-for-its-own-sessions.md)

## Context

A review skill pressed in a session's chat runs in a session of its own. That got a row at the top of the sidebar, beside
the session it reviews, and so did a session that goes on from a handoff. On 2026-12-31 Snuffish asked that whatever a
session starts stands under it, as a coordinator's sessions do, by one mechanism for both.

## Decision

- **Two things are started from a session:** a review skill run on its own changes, and a session that goes on from its
  handoff outside a plan. The phases of a plan stay one row, which stands for what each phase started and stays where
  its first phase was. A review of a pull
  request, a scheduled run and a cloud session brought home aren't started from a session.
- **Only the place is shared.** `parentsOf` says which session each one stands under, by its coordinator or else by what
  it was started from. The workspaces and the sidebar go by that alone. The rules of a coordinator (its limits, its wakes,
  Landing, and that its sessions ask before they send) still go by `startedBy`, which a session gets from a coordinator
  only.
- **It stays with that session,** as a coordinator's sessions do: on the panes of the same workspace, or in none.
- **Another session may share the workspace,** unless a coordinator leads it. You could put any two of your own side by
  side before, and still can.
- **A review of a coordinator's session stands in the coordinator's workspace,** though the coordinator didn't start it.
  It isn't on Landing, takes none of its places and doesn't wake it.
- **Once the session over it is archived, it has a row of its own.** Nobody chose to put those that are left together.
  So does what an earlier phase of a plan started, once that phase is archived.

We didn't give these sessions a `startedBy`. Everything that reads it takes it for a coordinator's, so each such place would
have had to ask which kind it is.

## Consequences

- Reviews that are open already go under their session at the next launch, since a review always kept what it reads. A
  session handed off to before this stays where it is.
- A handoff keeps the link of the session it came from, since `/clear` gives that one another conversation.
- One session can hold a long list. How that stays readable is [#2799](https://github.com/snuffish-labs/moonvane/issues/2799).
