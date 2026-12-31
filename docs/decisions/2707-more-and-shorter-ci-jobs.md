# 2707. More and shorter CI jobs: six visual, three unit, and *MoonVane* does two things at once

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [2626. CI's jobs take about the same time, and the unit tests run in two](2626-ci-jobs-of-about-the-same-length.md)

## Context

After [2678](2678-visual-tests-keep-their-pages.md) the longest job of a run took about 6 minutes, before 9.5
([#2618](https://github.com/snuffish-labs/moonvane/issues/2618)). It was a visual job most often, and one job in five got
a machine about a third slower than the others. *MoonVane* took 5 minutes, one step after another, while half of its
machine stood idle.

## Decision

- **A gallery test takes out what it doesn't look at.** axe and a screenshot read the whole page, which was up to thirty
  times slower than reading the one surface.
- ***MoonVane* runs the packages' suites in two rows at once, and the app launch tests too,** but for the three
  files that measure the app or what a drawing takes. Each row of launches has a display of its own, since windows on one display take each other's focus.
- **The visual tests run in six jobs, and MoonVane's unit tests in three.** With five and two, the unit tests were the
  longest once the others were shorter. Each new job costs about 45 seconds to install and build, together about what
  *MoonVane* no longer takes. With more jobs, a slow machine holds up less of the run.

Tried and left out:

- Letting Chrome keep its compiled scripts between tests, in a profile on disk: 5 to 8 % less for each opened page, and all
  pages of a file would share `localStorage`.
- One process for all pages of a site: no gain.
- Playing the Tour's demonstrations one after another in the same page: 10 % less for those files, about 5 seconds a job.

## Consequences

- A step that runs commands with `scripts/at-once.sh` shows what they printed only once they have ended.
- The longest file is now what a visual job can't be shorter than: `window.visual.test.ts`, about 3 minutes.
