# 2761. The visual tests run in seven CI jobs

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amends:** [2707. More and shorter CI jobs](2707-more-and-shorter-ci-jobs.md)

## Context

With six, a visual job was still the longest in 48 of 50 green runs: 238 to 268 seconds each (medians), where
*MoonVane* took 232 and the unit tests 185.

## Decision

The visual tests run in seven jobs, dealt by new times in `tests/visual/seconds.json`. Each then takes about as long as
*MoonVane*. An eighth would leave *MoonVane* the longest, so a run would hardly end sooner.

## Consequences

- A run asks for one machine more, for about 45 seconds of installing and building. When many runs share the 20
  machines, that is time others wait.
- To shorten a run further, *MoonVane* has to be split as well.
