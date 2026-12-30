# 1529. A decision record takes its pull request's number

- **Status:** Accepted; the index it says can still conflict is gone since [2489](2489-a-record-is-listed-nowhere-else.md)
- **Date:** 2026-12-24

## Context

A record took the next free number, and the docs check caught two that took the same one
([0043](0043-merge-friendly-docs.md)). With several lanes writing records on the same day, that happened often: 8 of the
60 newest failed CI runs on 2026-12-24 were such clashes. A clash shows only after `main` has moved, so the pull request's
own checks are green and the merge queue is the first to fail. The queue builds each pull request on top of those ahead
of it, so one clash also failed the four behind it, which had nothing to do with it.

Each clash also cost a round of renumbering: the file, its row, and every link to it.

## Decision

A record takes the number of the pull request that adds it, in four digits. GitHub gives each number once, so two
pull requests can't clash, whatever order they merge in. A pull request adds one record at most, and a second decision
goes in a pull request of its own. An issue's number won't do instead, since several pull requests can be parts of one
issue.

Records from before this one keep their numbers, those in open pull requests too.

## Consequences

- The draft pull request has to be open before the record has its name. The life cycle asks for an early draft anyway.
- Numbers have gaps, and follow when pull requests were opened, not when they merged. The date in each record says when
  it was decided.
- The docs check still fails on two records with one number. Pull requests opened before this one can still bring that,
  and are fixed the same way: the newer record takes its pull request's number.
- The index can still conflict: two pull requests that each add a row at its end merge by union in a local `git merge`,
  but not in GitHub's merge queue, which drops the later one until `main` is merged in.
- The rest of 0043 stands.
