# Design: Mocka

vc's panes wear **Mocka**, Klådler's look: the [Catppuccin](https://catppuccin.com) palettes, **Mocha** when the system is dark and **Latte** when it is light, with mauve as the brand. Peach (Mocha) or amber (Latte) means *look here*, blue means *working*, green means *done*. The whole window is in one mode at a time; the pane is told apart from the chat by surface step, not by flipping light and dark.

The role values are not defined here. They come from Klådler's tokens, [`src/ui/tokens.css`](../../src/ui/tokens.css) at the repository root, which `src/web/main.tsx` imports before `app.css`; Klådler's [`DESIGN.md`](../../DESIGN.md) is the full spec (every role in both modes, the AA adjustments, the contrast table). `app.css` adds only what vc alone uses (`--on-primary-disabled`, `--strip-frame-w`, `--finder-w`) and maps ui-sdk's `--ui-*` roles onto Mocka's. Replaced the Contact sheet look (dark chrome around a light table) on 2026-12-15, plan step 3a. Read this before you change the look of `src/web`.

## Rules

1. **Use role tokens in rules, never hex or Catppuccin names.** Write `var(--fg-2)`, `var(--surface-raised)`, `var(--accent)`. Colour literals live in `tokens.css` only; `tests/role-tokens.test.ts` at the root fails on one in `app.css`.
2. **One set of roles everywhere.** The chat, the pane and the popovers over it read the same roles; there is no stage scope. The pane is `--surface-raised`, the stage inside it and the chat around it are `--surface`, and whatever floats on the stage (inspector, view pill, latest reply, popovers) is `--surface-raised` with a `--line-pop` hairline.
3. **Elevation is tonal.** A raised surface is one step from the one under it: `--surface` → `--surface-raised` → `--surface-high`. No drop shadows (`--ui-shadow` is `none`).
4. **State never rests on colour alone.** Errors carry ✗ plus text, success carries ✓, and picks are a drawn ring.
5. **Disabled is a colour shift, not opacity.** Use `--fg-disabled` / `--line-disabled`, and `--primary-disabled` for the primary button.
6. **Spacing goes through `--space-*` and `gap`.** Containers set `gap`, and children drop their own margins. Prose in `.md` keeps its block margins.
7. **No new font sizes, radii or spacing values.** Use the scales below. If a design needs a value they don't have, change Klådler's `DESIGN.md` first.
8. **Screens keep their own colours.** Mocka styles the frame around a screen, never the screen Claude drew (`src/runtime/frame.css` is the screen's own).

## Colour

The roles, as named in Klådler's `DESIGN.md`:

| Role | Use |
|---|---|
| `--surface` / `-raised` / `-high` | Chat and stage / the pane, cards, popovers, inputs / selected row, hover |
| `--line`, `--line-control`, `--line-frame`, `--line-pop` | Hairlines / control edges (≥ 3:1) / strip frames and stage dots / popover edge |
| `--fg` / `--fg-2` / `--fg-3` | Body / secondary / meta (never `--fg-3` on `--surface-high`) |
| `--accent`, `--pick`, `--focus` | Links and pick labels / picks on screens / the focus outline |
| `--primary` / hover / active, `--on-primary` | Send, Answer, the mode that is on |
| `--success` `--warning` `--error` `--info` (+ `-surface`) | Klådler's `--done`, `--waiting`, `--error`, `--info` under vc's names |

## Type

- **UI:** Figtree 400/600/700 (`--font-ui`, `@fontsource/figtree`).
- **Mono:** JetBrains Mono 400/600 (`--font-mono`, `@fontsource/jetbrains-mono`). It's for frame numbers, meters, elapsed times, the contract chip, tool lines, key hints and code. Everything else uses the UI face.
- **Scale:** ratio 1.125 on a 13px base, in rem. Each size has a matching line height (`--leading-*`).

| Token | px | Use |
|---|---|---|
| `--text-xs` | 11 | Frame number, meters, key hints (the smallest size) |
| `--text-sm` | 12 | Buttons, badges, tool lines |
| `--text-base` | 13 | Body: chat, pane, dialogs |
| `--text-md` | 14.5 | Pane file name, dialog title |
| `--text-lg` | 16.5 | Question text |
| `--text-xl` | 18.5 | Connecting and handover titles |
| `--text-2xl` | 21 | Empty-pane headline |

- **Hierarchy:** weight and colour first, size second. Nothing is set below weight 400.

## Space, size and shape

- **Unit:** 4px × `--density`.
  - `--space-1` 4, `-2` 8, `-3` 12, `-4` 16, `-6` 24, `-8` 32, `-12` 48, `-16` 64.
  - `--space-half` (2px) is for key hints and chips only.
  - `--space-3` is the packed workhorse: inset of the bar, rail, popovers and messages. `--space-4` insets the pane, stage and dialogs.
- **Controls:** `--control-sm` 20px (step arrows, toggles), `--control-md` 28px (buttons, inputs), `--bar-h` 40px. Full-window overlays (History, Subagents, the finder, scrims) start at `--top-h`: `--bar-h` where a top bar renders (the phone, a handed-over session), 0 in the desktop shell.
- **Fixed widths:** `--strip-frame-w` 112px (a frame in the screen strip, the version fan and the sheet; also the sheet's label column), `--finder-w` 380px (the Go to finder popover).
- **Radii:**
  - `--radius-0` for frames, the pane, the stage, the screen strip and messages.
  - `--radius-1` (4px) for controls, key chips, chips and option rows.
  - `--radius-2` (6px) for cards, popovers, toasts, dialogs and what floats on the stage.
  - `--radius-full` for status pills and dots only.
  - Messages have no bubbles: the chat is a ruled transcript with a hairline between turns.
- **Rules:** `--rule` (1px) for every hairline and border. Focus is a 2px `--focus` outline with a 2px offset.

## Touch and phone

These are two separate switches:

- **Touch (coarse pointer).** `initPointer()` (`src/web/state/pointer.ts`) sets `data-pointer` on `<html>` before the first render. The touch settings apply to that attribute: `--density: 1.25`, controls 24/36px, a 48px bar (`app.css:51`). On the phone, taps are at least 44px tall (strip frames, the frame-number toggle, finder rows) and panel controls are 36px (the finder panel's input, chips and ✕, as `.bar-more`).
  - Key hints (`.kbd`) and the `?` shortcuts button are hidden under a coarse pointer. This is the one exception to the `CLAUDE.md` rule that a shortcut button shows its key.
  - `?pointer=coarse` or `?pointer=fine` in the URL forces either setting, so a headless browser can be shot as a phone.
- **Phone layout (under 768px).** `PHONE_QUERY` (`src/web/state/useMediaQuery.ts`) swaps the split view for two tabs, Chat and Screen, in `PhoneBar` (`src/web/chrome/PhoneBar.tsx`).
  - The desktop bar's status, contract, model, usage, Alerts, Export, History and Back move into the ⋯ menu (`OverflowMenu.tsx`).
  - Both views stay mounted, and the inactive one is hidden (`BodyLayout.tsx`). That keeps the chat scroll, the composer draft and the screen's picks across a tab switch or a resize across 768px. Never unmount the pane to switch views.
  - Maximize and the rail-resize hotkeys are off on the phone.
  - Phone labels may be shorter (`Accept rec.`, `Send`), but the accessible name stays the full one.

The pane header has a third switch of its own: the pane is a size container (`container: pane / inline-size`), and under 768px of the pane's own width `.pane-h` puts the file name on one row and the actions on the next. A wide chat rail turns it on with no viewport change. On the phone the actions row scrolls sideways instead of wrapping.

## App shell (2026-12-15)

The desktop has no full-width bar. Agreed in Visual Companion as `redesign-app-shell-directions-v3.html` (topic `app-shell`); the phone keeps `PhoneBar` and its tabs.

- **Rail strip:** a 44px strip left of the chat drawer (`RailStrip.tsx`): `Chat` (with an unread `● n` and the `layout.maximize` key), the status as one symbol (✓ ◌ ✗, tooltip carries the words), `⋯`, and `⟲` Back to CLI. The drawer is today's maximize: closed is `.body.max`. It closes when a screen arrives and opens when a turn ends with no screen waiting; a click on Chat wins until the next screen.
- **Drawer header:** two lines (`DrawerHeader.tsx`): folder, `⋯`, Back to CLI; then the status pill, model, `ctx n%` and the fullest limit in mono. The `⋯` menu (`MoreMenu.tsx`) holds model, effort and mode, Alerts, Export, History and the shortcuts. While the drawer is closed, a 340px latest-reply card floats bottom-left of the stage.
- **Pane toolbar:** one row, replacing the pane header, view bar and frame caption: steps, the screen's first h1/h2 (the frame runtime reports it) with the file name and version in mono after it, the mode buttons, and the contract chip at the right end. The strip below it is always open.
- **Departures from the rules above, agreed in the contract:** (a) the toolbar's mode buttons are borderless, and the one that is on fills with `--primary`; (b) the stage is a dotted canvas (a 1px `--line-frame` dot on a 16px grid) instead of ruled lines; (c) the view pill (bottom-left) and the inspector (right) float over the stage, each a `--line-pop` hairline on `--surface-raised`, no shadow. The inspector is 224px and holds the summary rows, the carry line and the send controls (note, Decide, Accept recommended, Send); under 1236px of pane width it folds to a chip `This screen · <summary> · Send ›`.
- **Stage banner:** a full-width `--warning-surface` bar across the top of the stage for Reconnecting, Stopped and Not subscription; ✗ plus text. While it shows, Send is disabled and the inspector says the picks are kept.
- **Pan and zoom:** at Fit the screen scrolls as before; zoomed, the stage scrolls both ways. The frame runtime forwards Ctrl+wheel (a pinch) as a zoom step and Space+drag as a pan.

## Components with a fixed form

- **Key chips:** `<Kbd>` (`src/web/chrome/Hotkeys.tsx`) renders through `useKeyLabel()`, which packs a chord with symbols: `Ctrl⇧E`, `Alt←`, `⇧R` (`⇧⌘E` on macOS). Never write the key into the label text. The chat cards' Accept chip uses the same form (`ACCEPT_KEY_LABEL` in `src/runtime/mcp-app.ts`).
- **Contract chip:** `contract ✓n ○n`, the number of stages passed and stages left in Proposed → Agreed → Built → Compared → Approved (`src/web/chrome/ContractChip.tsx`). The stage name and the open-row count go in its tooltip. The phone ⋯ menu shows the same line.
- **Topic count:** zero-padded `03 / 07` in the steps at the left of the pane toolbar. It counts topics (a screen and its later versions), not screens. When picks came back from the earlier version, `↳ from header-styles-v2.html` shows in the inspector.
- **Screen strip:** a row under the pane toolbar, always open on the desktop (the phone still opens it from its frame number), one frame per topic in first-shown order (`src/web/panes/ContactStrip.tsx`). A frame is two lines and no thumbnail: mono number, a `v3` badge when the topic has versions, a `✎2` comment count, and the state (an 8px `--pick` dot named "waiting", or `--success` `✓` with the picked letter); then the topic name. The open topic has a 2px `--pick` ring; a topic with versions has two flat offset edges behind it. Clicking a stack fans its versions out in a popover. `⊞ Sheet` (key `S`) at the end grows the strip into the sheet.
- **Sheet:** the strip grown to fill the pane, one row per topic and one frame per version, with the same frame parts (`ContactSheet.tsx`). The frame stays mounted underneath, so a waiting screen keeps its picks.
- **Go to finder:** a `--finder-w` popover from `⌕ Go to` (keys `G S`): a name-or-number input, Waiting · Sent · Commented chips, one row per screen version (`ScreenFinder.tsx`). On the phone it is a panel over the pane instead.
- **Who-lines:** chat turns start with a mono `You` or `Claude` line, drawn from a `data-who` attribute with CSS, so the message text stays clean.

## Checking a change

- **Screenshot every visible change.** Shoot the affected part headless against `dist/web` (as `CLAUDE.md` says) at 1440×900. For phone work, also shoot at 375×812 with `?pointer=coarse`.
- **Compare against the mockup when one exists.** `scripts/chrome-fixture.ts` serves the build with demo data on its own ports, for a vc compare (vc refuses to compare its own app). The agreed mockups for this design are `chrome-desktop-v2.html` and `chrome-phone.html` under `~/.cache/agent-artifacts/visual-companion/.visual-companion/8d0ff607-9553-4239-882f-58b2c57d9cd6/content/`.
- **Regenerate the docs images** with `npm run docs:screenshots` after a chrome change.
