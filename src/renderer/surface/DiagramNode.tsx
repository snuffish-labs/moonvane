// The `diagram` primitive: a flowchart written in Mermaid's syntax, laid out and drawn with MoonVane's own tokens.

import { type DslNode, type EvalScope, parseFlowchart } from "@moonvane/dsl";
import { type ReactNode, useId, useMemo } from "react";
import { bodyOf, strOf } from "./data-primitives.js";
import { type FlowLayout, layoutFlowchart, type PlacedEdge } from "./flow-layout.js";

/** Straight out of a node and into the next, with a curve between two layers. */
function pathOf({ points }: PlacedEdge, sideways: boolean): string {
  const [first, ...rest] = points;
  let at = first;
  return rest.reduce((d, p, i) => {
    const from = at ?? p;
    at = p;
    // A line of no length would leave the arrowhead at its end without a direction.
    if (i % 2 === 0) return from.x === p.x && from.y === p.y ? d : `${d}L${p.x} ${p.y}`;
    const mid = sideways ? (from.x + p.x) / 2 : (from.y + p.y) / 2;
    const bend = sideways ? `${mid} ${from.y} ${mid} ${p.y}` : `${from.x} ${mid} ${p.x} ${mid}`;
    return `${d}C${bend} ${p.x} ${p.y}`;
  }, `M${first?.x} ${first?.y}`);
}

function Links({ layout, sideways }: { layout: FlowLayout; sideways: boolean }) {
  const arrow = useId();
  return (
    <svg className="kd-surf-flow-links" width={layout.width} height={layout.height} aria-hidden="true">
      <marker
        id={arrow}
        viewBox="0 0 8 8"
        refX="7"
        refY="4"
        markerWidth="8"
        markerHeight="8"
        orient="auto"
        markerUnits="userSpaceOnUse"
      >
        <path className="kd-surf-flow-arrow" d="M0 0L8 4L0 8Z" />
      </marker>
      {layout.edges.map((edge) => (
        <path
          key={edge.id}
          className="kd-surf-flow-link"
          data-line={edge.line}
          d={pathOf(edge, sideways)}
          markerEnd={edge.arrow ? `url(#${arrow})` : undefined}
        />
      ))}
    </svg>
  );
}

/** A diagram's body is its positional string, or else `value=`. One that can't be drawn shows why, and its text. */
export function DiagramNode({
  node,
  scope,
  attrs,
  streaming,
  pin,
}: {
  node: DslNode;
  scope: EvalScope;
  attrs: Record<string, string | undefined>;
  streaming: boolean;
  pin: ReactNode;
}) {
  const label = strOf(node.props.label, scope);
  const written = bodyOf(node, scope);
  // While Claude writes, the last line may be half there, so only the lines before it are drawn.
  const body = streaming ? written.slice(0, Math.max(0, written.lastIndexOf("\n"))) : written;
  const drawn = useMemo(() => {
    const parsed = parseFlowchart(body);
    if ("error" in parsed) return parsed;
    return { layout: layoutFlowchart(parsed.chart), direction: parsed.chart.direction };
  }, [body]);

  if ("error" in drawn) {
    if (streaming) return <div className="kd-surf-flow kd-surf-muted">Drawing…</div>;
    return (
      <div className="kd-surf-flow" {...attrs}>
        <div className="kd-surf-diag" role="alert">
          Can't draw this diagram: {drawn.error}
        </div>
        <pre className="kd-surf-flow-source">{body}</pre>
      </div>
    );
  }

  const { layout, direction } = drawn;
  const nameOf = new Map(layout.nodes.map((n) => [n.id, n.label]));
  return (
    <figure className="kd-surf-flow" aria-label={label ?? "Diagram"} {...attrs}>
      <figcaption className="kd-surf-flow-head">
        {label}
        {pin}
      </figcaption>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a wide diagram scrolls, and the keyboard needs to reach it */}
      <section className="kd-surf-flow-scroll" aria-label={`${label ?? "Diagram"}, drawing`} tabIndex={0}>
        <div className="kd-surf-flow-canvas" style={{ width: layout.width, height: layout.height }}>
          <Links layout={layout} sideways={direction === "LR" || direction === "RL"} />
          {layout.nodes.map((n) => (
            <div
              key={n.id}
              className="kd-surf-flow-node"
              data-shape={n.shape}
              style={{ left: n.x, top: n.y, width: n.width, height: n.height }}
            >
              <span>{n.label}</span>
            </div>
          ))}
          {layout.edges.map((edge) =>
            edge.label ? (
              <span
                key={edge.id}
                className="kd-surf-flow-label"
                style={{ left: edge.labelAt.x, top: edge.labelAt.y }}
                aria-hidden="true"
              >
                {edge.label}
              </span>
            ) : null,
          )}
        </div>
      </section>
      <ul className="kd-sr-only">
        {layout.edges.map((edge) => (
          <li key={edge.id}>
            {nameOf.get(edge.from)} to {nameOf.get(edge.to)}
            {edge.label ? `: ${edge.label}` : ""}
          </li>
        ))}
      </ul>
    </figure>
  );
}
