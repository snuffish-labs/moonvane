# Design: Mocka

Klådler's look is **Mocka**: the [Catppuccin](https://catppuccin.com) palettes worn by Visual Companion's app shell. **Mocha** is the dark theme and **Latte** the light one, so Klådler matches a terminal and editor that already run Catppuccin. Mauve is the brand. Peach (Mocha) and amber (Latte) mean *a question is waiting*, blue means *working*, green means *done*. The theme words are *soft, cosy, pastel night*.

Chosen on 2026-12-15 from four directions (Kontaktark, Karta, Lykta, Mocka) on the [Klådler visual directions canvas](https://claude.ai/artifact/VHtwGnJyob4KR7wgnivvqz), which also holds the icon and Dock concepts. This file is the input for `/ds-make`: it names every token and the base components (button, card, question card, status pill, pane). No tokens or components exist in code yet.

## How it relates to vc

Klådler's window shows vc's own web app, and vc already styles everything through role tokens (`src/web/styles/app.css` in visual-companion, rules in its `DESIGN.md`). Mocka keeps vc's role **names**, its layout (rail strip, drawer, stage, pane toolbar, screen strip) and its rules, and replaces the role **values**:

- vc's chrome is dark and its stage is light, always. Mocka has one mode at a time: in Mocha both chrome and stage are Mocha, in Latte both are Latte. The stage is told apart by surface step (below), not by flipping light and dark.
- The mode follows the system appearance (`nativeTheme.shouldUseDarkColors`), with a manual override.
- Screens that agents render inside the stage keep their own colours. Mocka styles only the frame around them.

How the values reach vc's page (a theme stylesheet Klådler injects, or a theme hook in vc) is an implementation decision for `/ds-make`, not part of this file.

## Rules

vc's rules carry over unchanged. In short:

1. **Role tokens only.** Rules use `var(--fg-2)`, `var(--surface-raised)`. Catppuccin names (`--ctp-mauve`) and hex only define roles.
2. **Elevation is tonal.** A raised surface is one step lighter in Mocha and one step whiter in Latte. No drop shadows. A popover gets a `--line-pop` hairline.
3. **State never rests on colour alone.** Every state has its own ring shape (below) or a ✓ / ✗ glyph, plus a word.
4. **Disabled is a colour shift, not opacity.**
5. **Spacing through `--space-*` and `gap`.** Containers set `gap`; children drop their own margins.
6. **No new sizes, radii or spacing values.** Change this file first.
7. **Catppuccin values are used as published, except where they fail WCAG AA.** Then the colour is darkened in OKLCH with hue and chroma kept, and the change is listed under *AA adjustments*. Never lighten text below AA to match the original.

## Colour

### Catppuccin primitives

| Name | Mocha | Latte |
|---|---|---|
| crust | `#11111b` | `#dce0e8` |
| mantle | `#181825` | `#e6e9ef` |
| base | `#1e1e2e` | `#eff1f5` |
| surface0 / 1 / 2 | `#313244` `#45475a` `#585b70` | `#ccd0da` `#bcc0cc` `#acb0be` |
| overlay0 / 1 / 2 | `#6c7086` `#7f849c` `#9399b2` | `#9ca0b0` `#8c8fa1` `#7c7f93` |
| subtext0 / 1 | `#a6adc8` `#bac2de` | `#6c6f85` `#5c5f77` |
| text | `#cdd6f4` | `#4c4f69` |
| mauve | `#cba6f7` | `#8839ef` |
| lavender | `#b4befe` | `#7287fd` |
| blue | `#89b4fa` | `#1e66f5` |
| teal | `#94e2d5` | `#179299` |
| green | `#a6e3a1` | `#40a02b` |
| yellow | `#f9e2af` | `#df8e1d` |
| peach | `#fab387` | `#fe640b` |
| red | `#f38ba8` | `#d20f39` |

### Roles

`-surface` variants are the state colour mixed into base (16% in Mocha, 12–14% in Latte).

| Role | Mocha (dark) | Latte (light) | Use |
|---|---|---|---|
| `--surface` | `#181825` mantle | `#e6e9ef` mantle | Window, rail, drawer, stage |
| `--surface-raised` | `#1e1e2e` base | `#eff1f5` base | Cards, popovers, the pane, inputs |
| `--surface-high` | `#313244` surface0 | `#dce0e8` crust | Selected row, hover. Only `--fg` text on it |
| `--line` | `#313244` | `#dce0e8` | Hairlines between rows and turns |
| `--line-control` | `#6c7086` overlay0 | `#828496` ‡ | Input, button and card edges (≥ 3:1) |
| `--line-frame` | `#585b70` surface2 | `#acb0be` surface2 | Stage dots, strip frames |
| `--line-pop` | `#45475a` surface1 | `#9ca0b0` overlay0 | Popover hairline |
| `--fg` | `#cdd6f4` text | `#4c4f69` text | Body text |
| `--fg-2` | `#bac2de` subtext1 | `#5c5f77` subtext1 | Secondary text |
| `--fg-3` | `#a6adc8` subtext0 | `#65687e` ‡ | Meta, timestamps |
| `--fg-disabled` / `--line-disabled` | `#6c7086` / `#313244` | `#9ca0b0` / `#ccd0da` | Disabled text and edges |
| `--accent` | `#cba6f7` mauve | `#8737ed` ‡ | Links, pick labels |
| `--pick` / `--pick-surface` | `#cba6f7` / `#3d3652` | `#8839ef` / `#e1d7f4` | Picks on screens, the open topic |
| `--focus` | `#b4befe` lavender | `#687cf1` ‡ | 2px focus outline, 2px offset |
| `--primary` | `#cba6f7` mauve | `#8839ef` mauve | Send, Answer |
| `--primary-hover` / `-active` | `#b893e3` / `#a581cf` | `#7a22dd` / `#6c00cc` | |
| `--on-primary` | `#11111b` crust | `#eff1f5` base | Text on primary |
| `--primary-disabled` | `#313244` | `#ccd0da` | With `--fg-disabled` text |
| `--waiting` / `-surface` | `#fab387` peach / `#41363c` | `#9f5200` ‡ / `#ede3d7` | A question or approval needs you |
| `--working` / `-surface` | `#89b4fa` blue / `#2f364f` | `#0d57e5` ‡ / `#d6e0f5` | An agent turn is running |
| `--done` / `-surface` | `#a6e3a1` green / `#343e40` | `#047600` ‡ / `#dae7dd` | The turn ended, unseen |
| `--error` / `-surface` | `#f38ba8` red / `#402f42` | `#c3002d` ‡ / `#ecd6de` | Stopped, failed |
| `--info` / `-surface` | `#94e2d5` teal / `#313d49` | `#006f76` ‡ / `#d5e6ea` | Neutral notices |
| `--scrim` | crust at 60% | text at 40% | Behind dialogs |

‡ darkened for AA, see below. vc's `--success`, `--warning`, `--error` and `--info` map to `--done`, `--waiting`, `--error` and `--info`. Waiting and warning share a colour on purpose: both mean *look here*, and they never meet (warning is the stage banner, waiting is a ring or pill).

### AA adjustments (Latte only)

Mocha passes AA everywhere as published. These Latte colours are darkened in OKLCH, hue and chroma kept:

| Catppuccin | Published | Used | Why |
|---|---|---|---|
| subtext0 → `--fg-3` | `#6c6f85` | `#65687e` | 4.5:1 on mantle |
| overlay1 → `--line-control` | `#8c8fa1` | `#828496` | 3:1 on mantle |
| mauve → `--accent` | `#8839ef` | `#8737ed` | 4.5:1 on mantle (the primary fill keeps `#8839ef`) |
| lavender → `--focus` | `#7287fd` | `#687cf1` | 3:1 on mantle |
| blue → `--working` | `#1e66f5` | `#0d57e5` | 4.5:1 on its surface |
| green → `--done` | `#40a02b` | `#047600` | 4.5:1 |
| red → `--error` | `#d20f39` | `#c3002d` | 4.5:1 on its surface |
| teal → `--info` | `#179299` | `#006f76` | 4.5:1 |
| yellow → `--waiting` | `#df8e1d` | `#9f5200` | Peach darkened to pass turns red and merges with error, so Latte's waiting is darkened yellow |

### Contrast (worst case over `--surface` and `--surface-raised`)

| Pair | Mocha | Latte |
|---|---|---|
| `--fg` | 11.34 | 6.57 |
| `--fg-2` | 9.26 | 5.14 |
| `--fg-3` | 7.37 | 4.50 |
| `--accent` | 8.07 | 4.54 |
| `--fg` on `--surface-high` | 8.69 | 6.04 |
| `--on-primary` on `--primary` | 9.23 | 4.79 |
| `--waiting` / `--working` / `--done` / `--error` | 9.27 / 7.79 / 11.03 / 7.08 | 4.69 / 4.92 / 4.80 / 5.14 |
| each state on its own `-surface` | ≥ 5.32 | ≥ 4.50 |
| `--line-control` (UI, 3:1) | 3.36 | 3.03 |
| `--focus` (UI, 3:1) | 9.17 | 3.01 |

Latte sits close to the thresholds. Any change to a Latte value is re-checked before it lands. A contrast check over these pairs belongs in this repo's tests once `/ds-make` creates the tokens.

## Type

- **UI:** Figtree 400/600/700 (`--font-ui`; OFL, Google Fonts, bundle with `@fontsource`). Open and round, clear at 12px.
- **Mono:** JetBrains Mono 400/600 (`--font-mono`; OFL). Figures, meters, elapsed times, key hints, tool lines, code, session paths.
- **Fallbacks:** `system-ui, -apple-system, "Segoe UI", sans-serif` and `ui-monospace, SFMono-Regular, Menlo, monospace`.
- **Scale:** ratio 1.125 on 13px, in rem, the same steps as vc so no layout moves:

| Token | px | Leading | Use |
|---|---|---|---|
| `--text-xs` | 11 | 1.4 | Key hints, meters, pill labels (the smallest size) |
| `--text-sm` | 12 | 1.4 | Buttons, session names, tool lines |
| `--text-base` | 13 | 1.5 | Body: chat, cards, pane |
| `--text-md` | 14.5 | 1.3 | Pane title, dialog title |
| `--text-lg` | 16.5 | 1.25 | Question text |
| `--text-xl` | 18.5 | 1.2 | Window and handover titles |
| `--text-2xl` | 21 | 1.15 | Empty-state headline |

- **Hierarchy:** weight and colour first, size second. Nothing below weight 400. Small caps labels (`SESSIONS`) are mono, `--text-xs`, tracking +0.06em.

## Space, size and shape

- **Unit:** 4px × `--density` (1.25 under a coarse pointer), as in vc: `--space-half` 2, `-1` 4, `-2` 8, `-3` 12, `-4` 16, `-6` 24, `-8` 32, `-12` 48, `-16` 64.
- **Controls:** `--control-sm` 20px, `--control-md` 28px, `--bar-h` 40px (24/36/48 on touch).
- **Layout:** vc's app shell unchanged: rail strip 44px, drawer 360px, stage fluid. Klådler adds a **session list** in the drawer's place when more than one session is open: 176–240px, one row per session.
- **Radii** (the one place Mocka departs from vc, which is square):
  - `--radius-0` 0: the pane, the stage, the screen strip, the window edge.
  - `--radius-1` 4px: buttons, inputs, key chips, option rows.
  - `--radius-2` 6px: cards, question cards, popovers, dialogs.
  - `--radius-full`: status pills and dots only.
- **Rules:** `--rule` 1px for hairlines. Focus is a 2px `--focus` outline with a 2px offset.

## The å ring

The ring over the å in *Klådler* is the one "needs me" mark. It appears at 12px in pills, 14px in session rows and question headers, and in the Dock icon. Each state is a different shape, so it reads without colour:

| State | Shape | Colour |
|---|---|---|
| Idle | Hollow ring, 1.5px stroke | `--fg-2` (in the app), mauve (in the Dock) |
| Waiting | Filled disc | `--waiting` |
| Working | Broken ring (3 on, 2.2 off at 16px), static | `--working` |
| Done | Hollow ring with a tick inside | `--done` |

Errors are not a ring: they are `✗` plus text. **Motion is static by default:** the working ring does not spin. A one-shot 200ms fade when a state changes is allowed; honour `prefers-reduced-motion`.

## Base components

The set `/ds-make` builds first. All sizes come from the scales above.

### Button

- Height `--control-md`, inline padding `--space-3`, `--radius-1`, `--text-sm` weight 600, gap `--space-2` between icon, label and key chip.
- **Primary:** `--primary` fill, `--on-primary` text; hover and active step to `--primary-hover` / `-active`; disabled `--primary-disabled` with `--fg-disabled`. One primary per card or dialog.
- **Secondary:** transparent, 1px `--line-control` edge, `--fg` text; hover fills `--surface-high`.
- **Quiet:** no edge, `--fg-2` text; hover fills `--surface-high`. For toolbars.
- A button with a shortcut shows it as a key chip (`<Kbd>`, mono `--text-xs`, 1px edge in the text colour, `--radius-1`) as its last child, per visual-companion's `CLAUDE.md`. Hidden under a coarse pointer.

### Card

- `--surface-raised`, 1px `--line-control` edge, `--radius-2`, inset `--space-3`, vertical gap `--space-3`.
- Header row: mono `--text-xs` label in `--fg-2`, optional ring at its left.
- No shadow, no coloured left border.

### Question card

A card for an `AskUserQuestion` or an approval.

- Header: 14px waiting ring, then `QUESTION · <session>` in mono `--text-xs` weight 600, `--waiting`.
- Question text: `--text-lg` weight 600, `--fg`.
- Options: rows of radio or checkbox, `--radius-1`, 1px `--line-control` edge, inset `--space-2` `--space-3`; label `--text-base` weight 600, description `--text-sm` `--fg-2`. The chosen row's edge is `--primary`. A recommended option says so in its label.
- Footer: right-aligned Skip (secondary) and Answer (primary, `⌘↵` chip).
- Answered: the card collapses to one line with `✓` and the chosen label, `--done`.

### Status pill

- Height 20px, `--radius-full`, padding 0 `--space-2` 0 5px, gap 5px, mono `--text-xs` weight 600.
- `--<state>-surface` fill, `--<state>` text and a 12px ring of that state at the left. Error: `✗` instead of the ring.
- Labels: `waiting`, `working`, `done`, `✗ stopped`. The pill never holds more than a word and a count (`waiting 2`).

### Pane

- `--surface-raised`, `--radius-0`, framed by `--surface` around it. The stage inside keeps vc's 16px dot grid in `--line-frame`.
- Toolbar row: `--bar-h`, inset `--space-3`, steps and topic count in mono, title `--text-md` weight 600, mode buttons quiet, contract chip at the right.
- Popovers over the pane: `--surface-raised`, 1px `--line-pop`, `--radius-2`.

### Session row

- Two lines in a 176–240px list: 14px ring, session name `--text-sm` weight 600, then status and age in mono `--text-xs` `--fg-2` (`Question waiting · 2m`).
- Selected: `--surface-high` fill. Rows are separated by a `--line` hairline. Sorted waiting first, then done, then working, then idle.

## App icon and Dock

- **Icon:** the å in Figtree Bold, `text` colour, on a Mocha `base` squircle, with the ring in mauve. The Latte variant (`text` on Latte `base`, ring `#8839ef`) is its light appearance on macOS 26. A 1024px master on the macOS grid: 824px body, 185px corner. Below 48px the ring stroke grows to stay at least 2px on screen. Glyph and ring are separate layers so the system can render its own appearances.
- **Dock state:** macOS draws the Dock badge itself (always its red circle, text only), so the *kind* of state goes in the ring and only the *count* goes in the badge:

| State | Dock icon ring | Badge | Bounce |
|---|---|---|---|
| Idle | Hollow mauve | none | no |
| Waiting | Filled peach | count of open cards | once, informational, when a card opens unseen |
| Working | Broken blue, static | none | no |
| Done | Green, ticked, until the window is focused | none | no |

  With several sessions, the icon shows the most urgent: waiting, then done, then working. Unsigned builds get no notifications (`docs/architecture.md`), so this is the "needs me" signal until there is a signed app.

## Checking a change

- Check every text pair against the contrast table above in both modes; Latte has the least margin.
- Screenshot light and dark at 1440×900, and the Dock icon at 128, 64 and 32px.
- Compare against the Mocka board and the icon board on the [visual directions canvas](https://claude.ai/artifact/VHtwGnJyob4KR7wgnivvqz).
