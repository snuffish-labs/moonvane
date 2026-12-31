// Decides whether a pull request needs CI's builds and tests (.github/workflows/ci.yml). Reads the changed paths, one
// per line, on stdin and prints `true` or `false`. Only prose skips them: everything else, the workflow included, runs
// all of CI, because MoonVane's page and its packages build and test each other.

import { readFileSync } from "node:fs";
import { PARTS } from "../src/renderer/help/parts.ts";

/** The guide's pages that help in the app shows, which are part of its build. */
const IN_THE_APP = new Set(Object.values(PARTS).map(({ page }) => `docs/${page}.md`));

/** Prose no build or test reads. The board renders under docs/design/boards and reference docs under docs/reference are inputs to tests. */
function isProse(path: string): boolean {
  if (path.startsWith("docs/design/boards/")) return false;
  if (path.startsWith("docs/reference/")) return false;
  if (IN_THE_APP.has(path)) return false;
  if (path.startsWith("docs/")) return true;
  // A Markdown file at the root or a package's root; Markdown under src (prompts) ships.
  return /^(packages\/[^/]+\/)?[^/]+\.md$/.test(path);
}

export function needsBuild(paths: readonly string[]): boolean {
  return paths.length === 0 || !paths.every(isProse);
}

if (import.meta.main) {
  const paths = readFileSync(0, "utf8")
    .split("\n")
    .filter((line) => line !== "");
  process.stdout.write(`${needsBuild(paths)}\n`);
}
