import type { Mark, Point } from "../../main/feedback/feedback.js";

/** Length of each of the arrowhead's two lines, in CSS pixels, as in vc's Draw. */
const ARROW_HEAD = 10;

/** The ends of the two short lines of an arrowhead at `to`, pointing away from `from`; `k` scales CSS pixels. */
export function arrowHead(from: Point, to: Point, k: number): [Point, Point] {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const end = (side: number): Point => {
    const t = angle + Math.PI + (side * Math.PI) / 6;
    return [Math.round(to[0] + ARROW_HEAD * k * Math.cos(t)), Math.round(to[1] + ARROW_HEAD * k * Math.sin(t))];
  };
  return [end(-1), end(1)];
}

/** Where a mark's number sits: a pin's point, a box's top right corner, a stroke's start, an arrow's tail. */
export function anchorOf(m: Mark): Point {
  if (m.kind === "pin") return [m.x, m.y];
  if (m.kind === "box") return [m.x + m.w, m.y];
  if (m.kind === "arrow") return m.from;
  return m.points[0] ?? [0, 0];
}

/** A role token's colour as the page shows it now (tokens are light-dark() pairs, which a canvas can't read). */
function role(name: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

/** Each box's edge, pen stroke and arrow on `g` in the pick colour, as the marks show; `k` scales CSS pixels. */
export function strokeMarks(g: CanvasRenderingContext2D, marks: Mark[], k: number) {
  g.strokeStyle = role("--pick");
  g.lineWidth = 2 * k;
  g.lineCap = "round";
  g.lineJoin = "round";
  const line = (points: Point[]) => {
    g.beginPath();
    for (const [j, [x, y]] of points.entries()) {
      if (j === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
  };
  for (const m of marks) {
    if (m.kind === "box") g.strokeRect(m.x, m.y, m.w, m.h);
    if (m.kind === "pen") line(m.points);
    if (m.kind === "arrow") {
      const [a, b] = arrowHead(m.from, m.to, k);
      line([m.from, m.to]);
      line([a, m.to, b]);
    }
  }
}

/**
 * The screenshot with its marks drawn as the feedback view shows them: each box's edge, pen stroke and arrow, and
 * every mark's number in a filled circle. Sizes follow the view's CSS pixels, scaled to the screenshot's own.
 */
export function drawMarks(img: HTMLImageElement, marks: Mark[]): string {
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("This window can't draw the marks on the screenshot");
  g.drawImage(img, 0, 0);
  const k = img.naturalWidth / window.innerWidth;
  strokeMarks(g, marks, k);
  const [primary, onPrimary] = [role("--primary"), role("--on-primary")];
  marks.forEach((m, i) => {
    const [cx, cy] = anchorOf(m);
    g.fillStyle = primary;
    g.beginPath();
    g.arc(cx, cy, 10 * k, 0, 2 * Math.PI);
    g.fill();
    g.fillStyle = onPrimary;
    g.font = `600 ${11 * k}px "JetBrains Mono", monospace`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(String(i + 1), cx, cy);
  });
  return canvas.toDataURL("image/png");
}
