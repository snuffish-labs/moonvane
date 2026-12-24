# 1572. A big feature lands in a few combined pull requests

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Every step gets a small pull request of its own ([0001](0001-development-foundation.md)). For a feature of many steps,
each built on the one before, those merge one after another: the next waits until the one under it is in `main`, merges
`main` in, and then goes through the whole CI twice, on its own and in the merge queue.

The coordinator (CO1 to CO16) showed what that costs. On 2026-12-24 four of its pull requests in a row (1455, 1456, 1462
and 1467) merged 34 to 45 minutes apart, while 11 more were built and waiting: about seven hours of merging with nothing
left to write. The merge queue tests pull requests side by side, but that doesn't help a stack.

Snuffish asked whether everything could be squashed into one big pull request, and approved about three instead, for the
coordinator and for big features after it.

## Decision

Steps are still built and reviewed as small pull requests, but as stacked drafts. When four or more would merge one
after another, they land as about three combined ones. A group leaves the app working and can be undone on its own. What
guards the user, such as asking before a push, is a group by itself, and the guide page goes last. Fewer pull requests,
or ones that don't depend on each other, land as before.

What we didn't pick:

- **One pull request for the whole feature.** It needs the fewest CI rounds when all goes well. But one failing test or
  conflict holds up everything, and undoing one bug undoes the feature.
- **One pull request per step, always.** It is the easiest to undo, and too slow for a long stack.

## Consequences

- `main` has one commit per group, so a bug is traced to a step through the combined pull request, which lists the ones
  it replaced. Those are closed, not merged, and keep their review notes and side-by-sides.
- A combined pull request is often over 1000 lines. Its `Large PR:` line says which ones it combines; the size check
  stays as it is.
- It can carry several decision records, each numbered after the pull request it was written in. Those numbers are still
  given once, so this widens [1529](1529-records-take-the-pull-requests-number.md)'s one record per pull request without
  bringing clashes back.
- Finished steps reach `main` later than they would one by one, since they wait for their group.
- What would reopen this: CI or the merge queue getting fast enough that a long stack lands within an hour or two.
