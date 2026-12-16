// `npm run docs:screenshots` (plan D6c): copies the build's shots that `npm run compare` takes with each board's
// example data into the user guide, so the guide's pictures come from the build and can be made again after a change.

import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

/** The guide's pictures, from the board whose example data shows the view, in Mocha. */
const SHOTS = {
  "home.png": "First-mocha.png",
  "needs-you.png": "C-queue-mocha.png",
  "new-session.png": "C-new-mocha.png",
  "review.png": "V-Review-mocha.png",
} as const;

/** Copies each picture from `from` (compare's build shots) to `to`, and fails on any `npm run compare` didn't take. */
export function copyShots(from: string, to: string): string[] {
  const missing = Object.values(SHOTS).filter((shot) => !existsSync(join(from, shot)));
  if (missing.length > 0) throw new Error(`npm run compare took no ${missing.join(", ")} in ${from}`);
  mkdirSync(to, { recursive: true });
  return Object.entries(SHOTS).map(([picture, shot]) => {
    copyFileSync(join(from, shot), join(to, picture));
    return picture;
  });
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, "..");
  const written = copyShots(
    join(root, "dist", "screenshots", "compare", "build"),
    join(root, "docs", "guide", "images"),
  );
  process.stdout.write(`Wrote docs/guide/images: ${written.join(", ")}\n`);
}
