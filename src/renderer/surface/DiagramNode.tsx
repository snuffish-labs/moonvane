// The `diagram` primitive: a flowchart written in Mermaid's syntax, laid out and drawn with MoonVane's own tokens.

import { type DslNode, type EvalScope, type Flowchart, parseFlowchart } from "@moonvane/dsl";
import { type ReactNode, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { bodyOf, strOf } from "./data-primitives.js";
import { type FlowLayout, fitFlowchart, type PlacedEdge } from "./flow-layout.js";
import { Problem } from "./States.js";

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

/** A diagram with `bind` has boxes to press: one picks itself, and pressed again it lets go. */
type DiagramPick = { picked: string | undefined; onPick: (id: string) => void };

/** The drawing, turned to run down where it doesn't fit sideways, and its links in words. */
function Drawing({ chart, label, pick }: { chart: Flowchart; label: string; pick: DiagramPick | undefined }) {
  const scroll = useRef<HTMLElement>(null);
  const [room, setRoom] = useState(0);
  // Measured before the first paint, so a diagram that turns is never seen sideways first.
  useLayoutEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const measure = () => setRoom(el.clientWidth);
    measure();
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    resized?.observe(el);
    return () => resized?.disconnect();
  }, []);
  const { layout, sideways } = useMemo(() => fitFlowchart(chart, room), [chart, room]);
  const nameOf = new Map(layout.nodes.map((n) => [n.id, n.label]));
  return (
    <>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a wide diagram scrolls, and the keyboard needs to reach it */}
      <section ref={scroll} className="kd-surf-flow-scroll" aria-label={`${label}, drawing`} tabIndex={0}>
        <div className="kd-surf-flow-canvas" style={{ width: layout.width, height: layout.height }}>
          <Links layout={layout} sideways={sideways} />
          {layout.nodes.map((n) => {
            const style = { left: n.x, top: n.y, width: n.width, height: n.height };
            if (!pick) {
              return (
                <div key={n.id} className="kd-surf-flow-node" data-shape={n.shape} style={style}>
                  <span>{n.label}</span>
                </div>
              );
            }
            const picked = pick.picked === n.id;
            return (
              <button
                key={n.id}
                type="button"
                className="kd-surf-flow-node"
                data-shape={n.shape}
                aria-pressed={picked}
                style={style}
                onClick={() => pick.onPick(picked ? "" : n.id)}
              >
                <span>{n.label}</span>
              </button>
            );
          })}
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
    </>
  );
}

/** A diagram's body is its positional string, or else `value=`. One that can't be drawn shows why, and its text. */
export function DiagramNode({
  node,
  scope,
  attrs,
  streaming,
  pin,
  pick,
}: {
  node: DslNode;
  scope: EvalScope;
  attrs: Record<string, string | undefined>;
  streaming: boolean;
  pin: ReactNode;
  pick: DiagramPick | undefined;
}) {
  const label = strOf(node.props.label, scope);
  const written = bodyOf(node, scope);
  // While Claude writes, the last line may be half there, so only the lines before it are drawn.
  const body = streaming ? written.slice(0, Math.max(0, written.lastIndexOf("\n"))) : written;
  const drawn = useMemo(() => parseFlowchart(body), [body]);

  if ("error" in drawn) {
    if (streaming) return <div className="kd-surf-flow kd-surf-muted">Drawing…</div>;
    return (
      <div className="kd-surf-flow" {...attrs}>
        {label && <div className="kd-surf-flow-title">{label}</div>}
        <Problem title="Can't draw this diagram:">{drawn.error}</Problem>
        <pre className="kd-surf-flow-source">{body}</pre>
      </div>
    );
  }

  return (
    <figure className="kd-surf-flow" aria-label={label ?? "Diagram"} {...attrs}>
      <figcaption className="kd-surf-flow-head">
        {label && <span className="kd-surf-flow-title">{label}</span>}
        {pin}
      </figcaption>
      <Drawing chart={drawn.chart} label={label ?? "Diagram"} pick={pick} />
    </figure>
  );
}
