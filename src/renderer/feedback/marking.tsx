// Drawing marks on an image with the pointer: Send feedback's screenshot and a pasted image in the message box.

import { type MouseEvent, type PointerEvent, type RefObject, useRef, useState } from "react";
import { MAX_POINTS, type Mark, type Point } from "../../main/feedback/feedback.js";
import { arrowHead } from "./draw.js";
// Ink's strokes are styled there, with the rest of the marks.
import "./feedback.css";

export type Tool = Mark["kind"];

/** Smaller drags are taken as clicks, not boxes or arrows, as in vc's Draw. */
const MIN_BOX = 8;
const MIN_ARROW = 12;
/** A pen stroke keeps a point only this far from the last one, in the image's pixels. */
const PEN_STEP = 3;

/** A box from two corners in any order; null when it is too small to be meant. */
export function boxOf(a: Point, b: Point): Mark | null {
  const w = Math.abs(a[0] - b[0]);
  const h = Math.abs(a[1] - b[1]);
  if (w < MIN_BOX && h < MIN_BOX) return null;
  return { kind: "box", x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w, h, note: "" };
}

/** An arrow from where the drag began to where it is; null when it is too short to be meant. */
function arrowOf(from: Point, to: Point): Mark | null {
  return Math.hypot(to[0] - from[0], to[1] - from[1]) < MIN_ARROW ? null : { kind: "arrow", from, to, note: "" };
}

/** The stroke with `p` added, unless it is too close to the last point or the stroke is full. */
export function extend(points: Point[], p: Point): Point[] {
  const last = points.at(-1);
  if (points.length >= MAX_POINTS || (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < PEN_STEP)) return points;
  return [...points, p];
}

/** What a drag from `start` to `p` makes with `tool`, so far. */
function dragged(tool: Tool, start: Point, p: Point, sofar: Mark | null): Mark | null {
  if (tool === "box") return boxOf(start, p);
  if (tool === "arrow") return arrowOf(start, p);
  const points = sofar?.kind === "pen" ? sofar.points : [start];
  return { kind: "pen", points: extend(points, p), note: "" };
}

/**
 * The pointer handlers for the element around `image`: a click puts a pin, a drag a box, pen stroke or arrow, each
 * in the image's own pixels and handed to `put` once it is done. `drag` is the mark being drawn.
 */
export function useMarking(tool: Tool, image: RefObject<HTMLImageElement | null>, put: (mark: Mark) => void) {
  const start = useRef<Point | null>(null);
  const [drag, setDrag] = useState<Mark | null>(null);
  const at = (e: PointerEvent): Point => {
    const img = image.current;
    if (!img) throw new Error("The image isn't shown");
    const r = img.getBoundingClientRect();
    const scale = img.naturalWidth / r.width;
    return [Math.round((e.clientX - r.left) * scale), Math.round((e.clientY - r.top) * scale)];
  };
  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    // Keeps focus where it goes next (a new pin's note) instead of on the image the button went down on.
    e.preventDefault();
    const p = at(e);
    if (tool === "pin") return put({ kind: "pin", x: p[0], y: p[1], w: 0, h: 0, note: "" });
    start.current = p;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent) => {
    const from = start.current;
    if (from) setDrag((sofar) => dragged(tool, from, at(e), sofar));
  };
  const onPointerUp = (e: PointerEvent) => {
    const from = start.current;
    if (!from) return;
    const made = dragged(tool, from, at(e), drag);
    start.current = null;
    setDrag(null);
    if (made && (made.kind !== "pen" || made.points.length >= 2)) put(made);
  };
  // A right-click on the image would open the OS's menu and cut a drag short; Chromium skips Electron's
  // `context-menu` event when the page cancels this one.
  const onContextMenu = (e: MouseEvent) => e.preventDefault();
  return { drag, handlers: { onPointerDown, onPointerMove, onPointerUp, onContextMenu } };
}

/** A pen stroke's or an arrow's line as SVG points; null for marks drawn another way. */
function inkOf(m: Mark, k: number): string | null {
  if (m.kind === "pen") return m.points.join(" ");
  if (m.kind !== "arrow") return null;
  const [a, b] = arrowHead(m.from, m.to, k);
  return `${m.from} ${m.to} ${a} ${m.to} ${b}`;
}

/** Pen strokes and arrows, drawn over an image in its own pixels; `k` is image pixels per CSS pixel. */
export function Ink({ size, k, marks }: { size: { w: number; h: number }; k: number; marks: Mark[] }) {
  return (
    <svg className="kd-feedback-ink" viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="none" aria-hidden="true">
      {marks.map((m, i) => {
        const points = inkOf(m, k);
        // biome-ignore lint/suspicious/noArrayIndexKey: a mark's number is its place in the list.
        return points && <polyline key={i} points={points} />;
      })}
    </svg>
  );
}
