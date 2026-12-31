# 2678. The visual tests keep their pages open for each other

- **Status:** Accepted
- **Date:** 2026-12-30
- **Amends:** [2626. CI's jobs take about the same time, and the unit tests run in two](2626-ci-jobs-of-about-the-same-length.md)

## Context

The visual jobs decide how long a CI run takes ([#2618](https://github.com/snuffish-labs/moonvane/issues/2618)). Their
processors are busy nearly all the time, so only less work makes them faster. About 40 % of that work was opening the app:
each test had a page of its own, which is a new process that compiles 1.5 MB of script and paints for the first time.

[2626](2626-ci-jobs-of-about-the-same-length.md) left out one browser context for all pages of a file, since its pages would
share `localStorage`.

## Decision

- **A page that a test closes is emptied and given to the next test** that wants one of the same computer
  (`tests/visual/pages.ts`). Its scripts, listeners, routes, storage, cookies, size, theme and pointer go. One whose clock a
  test set, or whose test spoke to the browser directly, isn't kept, since that can't be undone.
- **Each page still has a context of its own**, so two tests at once share nothing.
- **A board is shot in both themes from one page.** The app follows the system's theme while it is open.

## Consequences

- The suite takes a third less time: 1,347 to 905 seconds on a machine with 4 processors.
- A test can now be affected by the one before it, if that one changed something `pages.ts` doesn't undo. A test that fails
  only together with others in its file points there. The first such thing was a mouse button that a test had left held down.
- That the app opens in Mocha is no longer tried for each board. The main window's own tests still open each view in it.
