# 2508. The app draws its own scrollbars

- **Status:** Accepted
- **Date:** 2026-12-30

## Context

The app had no scrollbar style, so Chromium drew its default one: 15px wide on Linux, with arrow buttons. On a desktop
that asks for more contrast it is white, in a white frame. Snuffish asked for one that feels native to the app and
picked *A. Slim line, always there* from
[three directions](https://claude.ai/artifact/1EptmTaDQDTGPQHiXKKd3m) on 2026-12-30
([#2505](https://github.com/snuffish-labs/moonvane/issues/2505)).

## Decision

- **One rule for every scrollbar,** in `src/ui/components.css`: a thin line in a lane of 8px, which fills it under the
  pointer.
- **The same on Linux and the Mac.** The Mac's own bars take no room and fade away, but then nothing says that a list
  goes on.
- **`::-webkit-scrollbar`, not `scrollbar-color`.** The standard properties keep the arrows on Linux, and the frame when
  the desktop asks for more contrast.
- **Still the browser's scrolling.** No scroll library, and no scrollbar built in script.
- **More contrast is answered in the app's colours,** with a stronger thumb that always fills its lane. Forced colours
  get the system's.

## Consequences

- An element that sets `scrollbar-color` or `scrollbar-width` loses the app's scrollbar, so nothing sets them but the
  sidebar's rail, which has none.
- On the Mac a pane that scrolls is 8px narrower than before.
- A drawing with code and the terminal don't get the rule. The drawing's frame has a copy in a layer, so a drawing's own
  rules win. The terminal draws its own bar, which wears the same look.
- Playwright hides scrollbars, so only `tests/visual/scrollbars.visual.test.ts` sees them.
