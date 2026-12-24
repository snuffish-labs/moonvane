# 0094. A drawing is a checked part of SVG that MoonVane draws itself

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

A surface has tables, charts, flowcharts and mockups, but no way to show a free picture: how a system fits together,
drawn, or a diagram no other primitive has a shape for
([#1477](https://github.com/snuffish-labs/moonvane/issues/1477)). Claude writes SVG well.
[Decision 0033](0033-agui-dsl-surfaces.md) keeps raw HTML and scripts out of surfaces, and SVG can carry both. It can
also load other files, name anything on the page by its id, and hold colours that suit only one theme.

## Decision

- **Take a list of SVG, not all of it.** `parseDrawing` in `packages/dsl/src/drawing.ts` knows which elements and
  attributes a drawing has and what each value looks like. Everything else is refused, so what SVG gains later, or what
  we never thought of, stays out until someone adds it.
- **Never insert markup.** The renderer creates each element from what the parser read. An SVG string never reaches the
  page, and no sanitizer has to be right about one.
- **Colours are role tokens.** `fill="accent"` works and `fill="#cba6f7"` doesn't. Every drawing suits Mocha and Latte.
- **A drawing keeps to itself.** Its ids get a prefix of their own when it is drawn, and it can name only what is in it.
- **Count what is drawn, not what is written.** A `use` can copy a group of `use`, so 25 short lines can draw millions of
  elements. The 2,000 a drawing may have are counted with every copy.
- **Say what is wrong.** Each refusal names the line and what to write instead, and goes back to Claude when the surface
  opens or is patched. A drawing from `$data` is checked when it is drawn, and shows the reason in its place.
- **State goes through the same check.** A value from `$ui` or `$data` is put in as the drawing is drawn, and has to be
  what a written one would have to be.
- **A press is one of the surface's own actions,** never a script, and only in a drawing written in the surface: `$data`
  can hold what others wrote, and must not get to say what a press does.
- **Ask for words.** A drawing without `alt` is refused, since nobody can read a picture aloud.

## Consequences

- No new dependency. A sanitizer such as DOMPurify would let more of SVG through, but it hands back markup to insert, and
  colours and ids would still need this parser.
- Claude can't use filters, masks, patterns, pictures or CSS in a drawing.
- A drawing can't compute anything. One that needs code gets a frame of its own, in
  [#1481](https://github.com/snuffish-labs/moonvane/issues/1481).
