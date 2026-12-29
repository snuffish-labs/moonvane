# 2409. The menu bar icon is an orange tile while something waits

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

While something waited, the Mac's menu bar icon got a small dot in its own colour ([0070](0070-closing-leaves-the-menu-bar.md)),
and the Linux icon didn't change. Snuffish didn't notice it and asked for an icon that stands out
([#2406](https://github.com/snuffish-labs/moonvane/issues/2406)).

A template image, which macOS recolours for a light or dark bar, has no colour of its own. The bar's tint follows the
wallpaper, not the theme, so MoonVane can't tell how dark it is.

## Decision

While something waits, the icon is a tile in Latte's peach with the Crescent Vane in dark on it, on the Mac and on
Linux. Snuffish picked it from [three drawn directions](https://claude.ai/artifact/H64o1cCDLqWVecXbg3Brem). The tile
brings its own background, so one image reads on every bar.

It replaces only the dot of 0070. The icon still never grows, and the count stays in the tooltip.

What we didn't pick:

- **The moon turns orange.** It is what the Dock icon does, but its thin shapes are weak on a light bar.
- **The icon fills in, in one colour.** macOS would still match it to the bar, but nothing in it says that it is urgent.

## Consequences

- macOS doesn't recolour the tile, so it looks the same on every bar.
- It is the loudest thing in the menu bar for as long as something waits, also for a mention that can wait for days.
- An icon in colour can't have a name that ends in `Template`, or macOS draws it in one colour.
