# 2910. The tests call git directly, past Claude Code's wrapper

- **Status:** Accepted
- **Date:** 2027-01-01
- **Amends:** [2881. `npm run check` runs its parts side by side](2881-the-check-runs-its-parts-side-by-side.md)

## Context

In Claude Code's shell, a wrapper stands before `git` on `PATH`. It reads a repository without running the programs its
settings name, which guards against a repository you don't trust. It also makes each read slower, and the tests make
thousands. `landing.test.ts` took 270 seconds with it and 45 without.

## Decision

The tests' `PATH` leaves the wrapper's folder out (`withoutGitWrapper` in `vitest.git.ts`). Their repositories are
throwaway ones the tests make themselves. Snuffish picked this on 2026-12-31.

Every other git command keeps the wrapper, and the tests keep Claude Code's other guards, such as the one on `rm`.

## Consequences

- `npm run check` takes 4 minutes and 54 seconds on four cores (one run), where it took 5:50.
- A test that runs git in a repository it didn't make has no such guard, so don't write one.
- If Claude Code moves the wrapper, the tests get slow again but don't fail.
