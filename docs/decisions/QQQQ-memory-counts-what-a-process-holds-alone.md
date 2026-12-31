# QQQQ. The memory budgets count what a process holds alone

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [0021. Performance budgets fail the build; trends only report](0021-performance-budgets.md)

## Context

The app launch test read each process's resident memory. That includes the pages of Electron's program file and the system's
libraries, over 100 MB in each process, which all of them share and the machine holds once.

In the night to 2026-12-31 the window went from about 190 to 212 MB
([#2721](https://github.com/snuffish-labs/moonvane/issues/2721)). On CI's machines, three launches of each commit, its own
memory was 52 to 58 MB before the change that did it (#2685) and 52 to 58 after. Only the shared pages had grown, from
107 to 120 MB up to 141 to 143, probably since the window now opens at another moment. The budgets had to go up for that, and a
real rise of the same size would have looked just like it.

## Decision

- **The test counts `RssAnon` and `RssShmem`,** what a process holds alone and what it shares as memory, and leaves out the
  pages of files.
- **The memory budgets are 1.25 × the largest of at least 10 runs,** where 0021 says 1.5. In 12 runs on three of CI's
  machines main took 92 to 94 MB, the window 67 to 72, a session 69 to 73 and two sessions 69 to 70. A slow machine makes a
  time longer, but not these. So a rise of some 20 MB now fails the build.

## Consequences

- The numbers are less than half of what they were, for the same app. The trend shows a large fall until the queue's
  last 20 runs all count this way.
- macOS doesn't tell the two apart, so on a Mac the test still prints all resident memory. CI checks the budgets on Linux.
