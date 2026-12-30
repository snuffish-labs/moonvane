import type { PicturePart } from "../../shared/other-app.js";

/** A shadow is lighter than this, and a window that is a little see-through, such as a terminal, darker. */
const SOLID = 128;

/**
 * Where a window is in a picture of it from a Linux desktop, which is as large as the screen, see-through, and has the
 * window's shadow in it. `rgba` is the picture's four bytes for each point.
 */
export function solidPart(rgba: ArrayLike<number>, width: number, height: number): PicturePart {
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if ((rgba[(y * width + x) * 4 + 3] ?? 0) < SOLID) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  if (right < 0) return { x: 0, y: 0, width: 1, height: 1 };
  return {
    ...{ x: left / width, y: top / height },
    ...{ width: (right - left + 1) / width, height: (bottom - top + 1) / height },
  };
}
