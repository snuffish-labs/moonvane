# 2112. A drag in the list of workspaces only changes its order

- **Status:** Accepted
- **Date:** 2026-12-27

## Context

*Your order* was the order the workspaces were made in, and nothing could change it. A row could be dragged, but a drop
on another row joined the two workspaces ([0026](0026-workspaces.md)). On 2026-12-27 Snuffish tried to sort the list by
dragging and couldn't. From [three directions](https://claude.ai/artifact/383qGFDCRDQP1azQgzvchE), a line between
rows, rows that make room and a grip to move by, they picked the second
([#2111](https://github.com/snuffish-labs/moonvane/issues/2111)).

## Decision

- **A row dragged in the list moves its workspace, and does nothing else.** The other rows make room as it goes, so you
  see the order before you let go. A session joins another on a pane of the open one, or with V, S and T. "Drop here for
  its own row" stays for a session that shares its workspace.
- **The whole workspace moves,** also one with several sessions and a coordinator with those it started. Only a row with
  one session, or a coordinator's own, can go onto a pane too: with several it isn't clear which one would.
- **A row moves among its kind:** the pinned, those that need you, the rest. The list sorts those groups itself
  ([0085](0085-the-order-of-workspaces.md)), so a place in another one wouldn't hold. Cloud sessions stand first and
  don't move.
- **A drop in Recent activity switches to Your order,** which then starts as the order you saw. In Your order main is told
  only the order within the group, so a workspace that needs you for a minute goes back to its own place after.

## Consequences

- Joining a workspace that isn't open takes one step more: open it first.
- The order couldn't be changed with the keyboard at first. ⌥↑, ⌥↓ and the row's menu do it since
  [#2114](https://github.com/snuffish-labs/moonvane/issues/2114), by the same rules.
