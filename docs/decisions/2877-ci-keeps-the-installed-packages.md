# 2877. CI keeps the installed packages

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

A run's longest chain holds two jobs that each installed the packages: a part of the unit tests, then *Coverage*. Each of
the 21 jobs took about 20 seconds for it, with npm's own cache, half a gigabyte, fetched first. Five ways were timed on GitHub's machines
on 2026-12-31, five jobs each. The medians, from npm's cache to a full `node_modules`:

| Way | Seconds |
| --- | --- |
| `npm ci`, as before | 22 |
| `npm ci` without install scripts, audit and network checks | 17 |
| `node_modules` from a cache | 6 |
| The same without the packages for musl | 6 |
| The same without Claude Code's program too | 3 |

## Decision

- **`main` keeps `node_modules` in GitHub's cache** for each `package-lock.json` and `.nvmrc`, and CI's jobs take it. A
  run sees only the caches of its own branch and of `main`, and no pull request can change `main`'s.
- **Without one, a job runs `npm ci`,** as it did.
- **The docs job always installs.** `npm ci` is also what checks that the lockfile fits its `package.json`, and this job
  is far from the longest.
- **Building and releasing the app always install,** so what ships never comes from a cache.

Left out: a cache without Claude Code's program. It saves three seconds more, but a test that starts to use the program would
pass where the packages were installed and fail where they were kept.

## Consequences

- In whole runs, where some 20 jobs fetch at once, a job has its packages after 8 seconds instead of 22.
- A pull request that changes the lockfile takes longer than others, and so do the runs in the minute after it merges.
- The cache is about 490 MB for each lockfile, of the 10 GB the repository has. GitHub drops the ones longest unused.
