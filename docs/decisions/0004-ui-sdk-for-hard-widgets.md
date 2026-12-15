# 0004. ui-sdk for the hard widgets

- **Status:** Approved
- **Date:** 2026-12-15
- **Supersedes:** the "no UI kit" part of the UI row in [0003](0003-tech-stack.md)

## Context

vc's panes are built on `@ui-sdk/core` and `@ui-sdk/react` (vercel-labs, Apache-2.0): 14 of its components in 19 of
vc's 45 web files. From plan step 3 those panes render inside Klådler's renderer, so ui-sdk ships in Klådler either
way. ui-sdk is headless: it gives behaviour, keyboard handling and accessibility, and no styles.

Against it: it first appeared on npm on 2026-11-12 and is still `0.1.0-beta.25` after about 25 betas in a month.
Betas break behaviour; beta.24 to beta.25 changed three things vc's tests caught (core and react must move together,
the resizable handle got its own double-click reset, a segmented control inside a toolbar joined its arrow-key
navigation).

The alternatives are a second behaviour library (such as Radix) in the same window, or hand-built focus traps,
menus, a command palette, splitters and an accessible tree, which agents tend to get subtly wrong. Agreed with
Snuffish on 2026-12-15.

## Decision

- Klådler uses ui-sdk for widgets with real behaviour: dialog and alert dialog, popover, menu, command (the ⌘K
  palette), toast, resizable, tree, tabs, toolbar, segmented control, radio and toggle groups.
- Everything else stays plain React on the role tokens in `src/ui/tokens.css` (button, card, status ring, session
  row and the like), as 0003 says. A plain component is not rebuilt on ui-sdk without a reason in its PR.
- `DESIGN.md` still owns the look: ui-sdk parts are styled through their `data-slot` attributes with role tokens
  only.
- Both packages are pinned to the same exact version, everywhere they are used. An upgrade is its own PR that moves
  them together and passes the end-to-end tests; behaviour changes it brings are named in the PR and tested.
- Klådler adds the dependency in the first PR that needs one of these widgets, not before.

## Consequences

- One behaviour library across Klådler and vc's panes, with the keyboard and accessibility rules in one place.
- Upgrades cost work every few weeks while ui-sdk is in beta. Dependabot groups the two packages so they arrive in
  one PR.
- If ui-sdk is abandoned or stays unstable, replacing it touches only the widgets listed above. That needs a new
  record.
