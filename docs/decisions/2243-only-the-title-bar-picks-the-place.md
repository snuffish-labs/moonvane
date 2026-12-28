# 2243. Only the title bar picks the place

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

[Decision 2218](2218-one-place-for-the-whole-window.md) put one switch in the title bar for every list, and kept the
pills for each repository over My work and Pull requests, which made the same pick. With both in use, Snuffish asked for
the pills to go, since the switch does the same (2026-12-28).

## Decision

- **No pills over My work and Pull requests.** The switch (⇧F) is the one way to pick a place there, as in every other
  list. This changes that point of decision 2218, and the rest of it stands.
- **One repository out of a project is picked in View (V)** in Pull requests. A tag over the list says so, *Only
  shop-api*, as for the other things View leaves out, and a press brings back the project's others.

## Consequences

- How many items each repository has no longer shows. Pull requests can be grouped by repository instead.
- The list starts one line higher.
