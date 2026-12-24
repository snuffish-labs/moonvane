// The `drawing` primitive: a picture Claude wrote as SVG. Each checked element is made here, never put in as markup, and
// every colour is a role token (decision 0094).

import { type Drawing, type DrawingEl, type DslNode, type EvalScope, parseDrawing } from "@moonvane/dsl";
import { type CSSProperties, createElement, type ReactNode, useId, useMemo } from "react";
import { bodyOf, strOf } from "./data-primitives.js";
import { Problem } from "./States.js";

/** A picture grows with a wide stage until its words are half again as large as they were drawn. */
const MOST_GROWTH = 1.5;

const COLOURS: ReadonlyMap<string, "fill" | "stroke" | "stopColor"> = new Map([
  ["fill", "fill"],
  ["stroke", "stroke"],
  ["stop-color", "stopColor"],
]);

/** React's name for an SVG attribute: `stroke-width` is `strokeWidth`. */
const reactName = (name: string): string => name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());

/** Every id, and what names one, starts with the drawing's own prefix, so two drawings on a page never meet. */
const ownValue = (name: string, value: string, own: string): string =>
  name === "id" ? `${own}${value}` : value.replace(/^(?:url\()?#/, (start) => `${start}${own}`);

function propsOf(el: DrawingEl, own: string): { style: CSSProperties } & Record<string, unknown> {
  const props: Record<string, unknown> = {};
  const style: CSSProperties = {};
  for (const [name, value] of Object.entries(el.attrs)) {
    const colour = COLOURS.get(name);
    const plain = value === "none" || value === "currentColor" || value.startsWith("url(");
    // A style also for the plain ones: the tile's own fill would win over an attribute.
    if (colour) style[colour] = plain ? ownValue(name, value, own) : `var(--${value})`;
    else if (name === "font-family") style.fontFamily = value === "mono" ? "var(--font-mono)" : "var(--font-ui)";
    else props[reactName(name)] = ownValue(name, value, own);
  }
  return { ...props, style };
}

/** The key is its place: a changed drawing is a new one, and none of its elements keeps anything. */
function elementOf(el: DrawingEl | string, own: string, key: number): ReactNode {
  if (typeof el === "string") return el;
  return createElement(
    el.tag,
    { key, ...propsOf(el, own) },
    el.children.map((child, i) => elementOf(child, own, i)),
  );
}

function Picture({ drawing: { svg, width }, alt, own }: { drawing: Drawing; alt: string; own: string }) {
  const { style, ...props } = propsOf(svg, own);
  return (
    <svg {...props} role="img" aria-label={alt} style={{ ...style, maxWidth: width * MOST_GROWTH }}>
      {svg.children.map((child, i) => elementOf(child, own, i))}
    </svg>
  );
}

/** A drawing's body is its positional string, or else `value=`. One that can't be drawn says why. */
export function DrawingNode({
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
  const alt = strOf(node.props.alt, scope) ?? label ?? "Drawing";
  const body = bodyOf(node, scope);
  const read = useMemo(() => parseDrawing(body), [body]);
  // Letters and digits only, since the id also stands inside `url(#…)`.
  const own = `d${useId().replace(/\W/g, "")}-`;

  if (streaming && "problems" in read) return <div className="kd-surf-drawing kd-surf-muted">Drawing…</div>;
  return (
    <figure className="kd-surf-drawing" aria-label={label ?? alt} {...attrs}>
      <figcaption className="kd-surf-flow-head">
        {label && <span className="kd-surf-flow-title">{label}</span>}
        {pin}
      </figcaption>
      {"problems" in read ? (
        <Problem title="Can't draw this:">
          {read.problems.map(({ line, message }) => (
            <div key={`${line}:${message}`}>
              Line {line}: {message}
            </div>
          ))}
        </Problem>
      ) : (
        <Picture drawing={read.drawing} alt={alt} own={own} />
      )}
    </figure>
  );
}
