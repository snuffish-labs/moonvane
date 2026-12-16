import type { Mark } from "../../feedback.js";

/** A role token's colour as the page shows it now (tokens are light-dark() pairs, which a canvas can't read). */
function role(name: string): string {
  const probe = document.createElement("span");
  probe.style.color = `var(${name})`;
  document.body.append(probe);
  const color = getComputedStyle(probe).color;
  probe.remove();
  return color;
}

/**
 * The screenshot with its marks drawn as the feedback view shows them: each box's edge, and every mark's number in a
 * filled circle. Sizes follow the view's CSS pixels, scaled to the screenshot's own.
 */
export function drawMarks(img: HTMLImageElement, marks: Mark[]): string {
  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("This window can't draw the marks on the screenshot");
  g.drawImage(img, 0, 0);
  const k = img.naturalWidth / window.innerWidth;
  const [pick, primary, onPrimary] = [role("--pick"), role("--primary"), role("--on-primary")];
  marks.forEach((m, i) => {
    if (m.kind === "box") {
      g.strokeStyle = pick;
      g.lineWidth = 2 * k;
      g.strokeRect(m.x, m.y, m.w, m.h);
    }
    const [cx, cy] = m.kind === "box" ? [m.x + m.w, m.y] : [m.x, m.y];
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
