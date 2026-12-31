## Plan step

<!-- Which step of docs/design/plan.md this does, or the bug it fixes. One step (or one named part of it) per PR, or one group of a big feature (AGENTS.md, Landing a big feature). -->

## What changes

<!-- What the user or the next module sees now. Plain sentences, not a file list. -->

## Checks

- [ ] `npm run check` passes
- [ ] Every behaviour change has a test that fails without it
- [ ] No TODOs, commented-out code, unused options or silent fallbacks
- [ ] Docs: the pages this changes, from AGENTS.md's *Which page a change updates*, are updated, and named here:
      <!-- e.g. docs/architecture.md (Settings row), plan.md ticked. Or "none" and why. -->
- [ ] New runtime dependencies (if any) are named below with why
- [ ] `/code-review` run on the diff; findings and fixes noted below

For UI changes:

- [ ] Role tokens only; no new sizes, radii or spacing outside `DESIGN.md`
- [ ] Shortcuts shown as key chips; works with the keyboard alone; reduced motion handled
- [ ] Design decisions (if any) picked by the user from three drawn directions, linked here: <!-- or "none": the approved board settles it -->
- [ ] Right-click option checked (AGENTS.md, rule 14); the menu or entry added, or why there is none: <!-- e.g. "Copy link in the row's menu" -->
- [ ] Tab key checked (AGENTS.md, rule 15); the tabs or filters ⇥ now steps through, or why it doesn't: <!-- e.g. "none: no tabs or filters added" -->
- [ ] Canvas board(s) named here: <!-- e.g. *Review a screen* -->
- [ ] Mockup-vs-build side-by-side in Mocha and Latte at 1440×900 attached, with the board's example data
- [ ] Every remaining difference from the board listed under Follow-ups
- [ ] `/design-review` run on the side-by-side; findings and fixes noted below

## Review notes

<!-- What /code-review and /design-review found and what you changed. -->

## Follow-ups

<!-- Anything noticed but left out of this PR. -->
