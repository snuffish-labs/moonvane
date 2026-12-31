# 2814. Every interface change checks for a Tab key

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

⇥ and ⇧⇥ already step through the tabs or filters of the palette, the shortcuts sheet, a coordinator, History,
Performance, Work and the pull requests. The filter chips in Needs you were left out, and nothing in `AGENTS.md` made
later work think of it. On 2026-12-31 Snuffish asked for ⇥ there, and for a rule that checks whether a Tab key is
feasible, as [2340](2340-check-for-a-right-click-option.md) does for right-click menus.

## Decision

Rule 15 in `AGENTS.md`: a change that adds or alters a row of tabs, filters or other choices of which one shows checks
whether ⇥ and ⇧⇥ should step through it. If so, the same pull request builds it. If not, the pull request says why.

- **It works as in the views that have it:** `stepTabs` (`src/renderer/tabs.ts`), going round at the ends, with a ⇥ chip
  at the row's end. That needs no new pick from three directions. Anything else does.
- **What ⇥ reached before stays within reach of the keyboard,** since ⇥ also goes from control to control. In a text
  field, in code and among the buttons of what is open, ⇥ keeps that job. The one exception is a search field over its
  own tabs, as in the palette, where ⇥ steps them and the focus stays in the field.
- **One row for each view.** Where a view has two, ⇥ steps the outer one and the inner one gets other keys, as the
  filters in a review's Threads have [ and ].

What we didn't pick:

- **⇥ on every row of choices.** In a dialog or a form it would keep you from the next field, so the rule asks for a
  check.
- **A sweep through the views that lack it.** Snuffish asked for a rule for later work, not for one.

## Consequences

- A pull request that adds or changes tabs or filters can grow by a key and its test.
- Views that lack the key today get it only when a step touches them.
