// The marks Send feedback draws on a screenshot, which the page draws and main checks (src/main/feedback/feedback.ts).

/** A point on the screenshot, in its own pixels. */
export type Point = [x: number, y: number];

/**
 * A mark on the screenshot, in the screenshot's own pixels, with its note: a pin (no size), a box, a pen stroke by its
 * points, or an arrow from its tail to the point it points at.
 */
export type Mark = (
  | { kind: "pin"; x: number; y: number; w: number; h: number }
  | { kind: "box"; x: number; y: number; w: number; h: number }
  | { kind: "pen"; points: Point[] }
  | { kind: "arrow"; from: Point; to: Point }
) & { note: string };

/** The most points a pen stroke keeps; the view thins a longer one. */
export const MAX_POINTS = 500;
