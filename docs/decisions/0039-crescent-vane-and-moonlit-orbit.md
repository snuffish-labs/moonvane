# 0039. Crescent Vane icon and Moonlit Orbit working spinner

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

[Decision 0038](0038-rename-to-moonvane.md) renamed the app to MoonVane while keeping the earlier four-point Spark
icon unchanged so the rename PRs stayed small. Now that the rename is in place, Snuffish reviewed six MoonVane logo
directions and eight spinner proposals in Mocha and Latte and picked **Crescent Vane** for the brand mark and
**Moonlit Orbit** as the default working spinner.

## Decision

- **The mark is the Crescent Vane.** A crescent moon in `--accent` cradling a northeast directional vane dart in
  `--spark-moon` with a central pivot jewel in `--accent`, replacing the four-point star and dot. This supersedes the
  "What stays" clause for the Spark icon in [decision 0038](0038-rename-to-moonvane.md).
- **Two optical cuts.** Sizes above 16px (app icon, Dock states, empty states and PR pictures) draw on a 100 grid with
  the pivot jewel. Sizes of 16px and below (12px pills, 14px rows, 16px menu-bar template) use a fuller 16-grid cut
  without the sub-pixel pivot so the silhouette stays crisp at micro sizes and in monochrome.
- **Moonlit Orbit is the default working spinner.** `DEFAULT_SETTINGS.workingSpinner` changes from `"turn"` to
  `"orbit"`: the Crescent Vane holds poised at 0.62 scale while a quarter arc and leading satellite pip in
  `--spark-moon` orbit smoothly around it (`--spin-orbit: 1.8s`).
- **Existing setting values stay valid.** `WORKING_SPINNERS` keeps all five keys (`orbit`, `turn`, `twinkle`, `arc`,
  `still`) so existing `settings.json` files read without error. `turn` sways the vane on its pivot (`2.8s`), `twinkle`
  illuminates four cardinal ticks in sequence (`1.6s`), `arc` orbits an `--accent` quarter arc (`1.8s`), `breathe`
  scales and tilts gently (`3.2s`) and `ripple` sends two `--spark-moon` rings with a one-shot vane gust (`1.2s`).
  Under `prefers-reduced-motion: reduce`, every spinner falls back to the still Crescent Vane.
- **Internal names stay.** The React component (`Spark`) and `.kd-spark*` CSS classes keep their names so callers do
  not churn.

## Consequences

- `npm run icons` renders the Crescent Vane across the 1024px icons, `icon.icns`, all eight Dock state icons and the
  monochrome menu-bar templates.
- The README banners (`assets/readme/banner.png`, `banner-latte.png`), `social-preview.png` and guide screenshots show
  the Crescent Vane and Moonlit Orbit default.
- Users who previously left `workingSpinner` unset automatically get Moonlit Orbit; users who explicitly saved another
  choice keep it.
