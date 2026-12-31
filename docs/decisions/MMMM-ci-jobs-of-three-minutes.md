# MMMM. Every CI job takes about three minutes

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [2707. More and shorter CI jobs](2707-more-and-shorter-ci-jobs.md),
  [2761. The visual tests run in seven CI jobs](2761-seven-visual-jobs.md)

## Context

A run was as long as its longest job, about four minutes, and each job spent some 35 seconds of that on fetching the code,
installing and building. Of the repository's 197 MB, 170 are pictures that only the visual tests and the docs check read.
*MoonVane* took 230 seconds, 55 of them for the packages' suites. The unit tests took 185, and *Coverage*, which waits
for them, 45 more.

## Decision

- **The checkout leaves the pictures out.** The jobs that read them fetch them while `npm ci` runs, which takes longer.
- **The packages' suites run in the docs job,** which took 40 seconds.
- **The visual tests run in eight jobs and the unit tests in four,** so that the unit tests with *Coverage* after them, the
  visual jobs and *MoonVane* all end at about the same time.

Left out: keeping the visual jobs without the boards in the merge queue, where nobody looks at the side-by-sides. The tests
read a board before they draw one, in some 25 places, and fetching them costs no time beside `npm ci`.

## Consequences

- A run has 15 jobs that check something, where it had 13, and the 20 machines are shared by every run. Two runs at once wait for each
  other more than before, and each is done sooner.
- A new test that reads a picture needs a job that fetches them.
