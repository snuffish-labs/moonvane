# 0042. Surfaces draw Mermaid flowcharts with our own small parser and layout

- **Status:** Accepted
- **Date:** 2026-12-21

## Context

A surface needs a `diagram` primitive for architecture reviews
([#704](https://github.com/snuffish-labs/moonvane/issues/704)). Claude already writes Mermaid well, so its flowchart
syntax is the natural input. The `mermaid` package is a heavy way to draw it: version 13 is 16.7 MB unpacked before its
own dependencies. It also renders an SVG string with its own style sheet, which would have to be inserted as markup and
themed from outside. [Decision 0033](0033-agui-dsl-surfaces.md) keeps raw HTML out of surfaces, and
[`DESIGN.md`](../../DESIGN.md) wants role tokens only.

## Decision

- **Take Mermaid's flowchart syntax, without subgraphs or styling.** `parseFlowchart` in `packages/dsl/src/flowchart.ts`
  reads it. The other Mermaid diagrams are left out.
- **Lay it out ourselves.** `src/renderer/surface/flow-layout.ts` puts nodes in layers, reorders each layer to undo
  crossings and bends long links around the nodes between.
- **Draw nodes as elements and links as SVG,** with role tokens, so text wraps, follows the theme and can be read aloud.
- **Say what can't be drawn.** A diagram written into the surface is checked when it opens, so Claude gets the line and
  the reason and can fix it. One bound to `$data` shows the reason above its text.

## Consequences

- No new dependency, and nothing from Claude is inserted as markup.
- Large graphs get more crossings than a full layout engine would give. A surface is meant for a diagram a person can
  review at a glance.
- If sequence or state diagrams are needed often, compare adding `mermaid` with extending the parser again.
