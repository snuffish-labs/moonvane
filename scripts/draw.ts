// `npm run draw -- <board> <file>`: draws three design directions on a view of the built app (AGENTS.md, Design
// decisions are the user's). `npm run compare` already opens the view of every board with its example data, so this runs
// the board's compare test, and tests/visual/side-by-side.ts draws on the open view instead of comparing it.

import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";

const [board, file] = process.argv.slice(2);
if (!board || !/^[\w-]+$/.test(board) || !file) {
  console.error("Usage: npm run draw -- <board> <file.mjs>, such as npm run draw -- CO-landing /tmp/directions.mjs");
  process.exit(1);
}
const root = resolve(import.meta.dirname, "..");
const directions = resolve(file);
const out = join(root, "dist", "screenshots", "directions", board);
const sheet = join(out, "sheet.png");
for (const [path, why] of [
  [directions, "There is no such file"],
  [join(root, "dist", "renderer", "index.html"), "Run npm run build first"],
] as const) {
  if (existsSync(path)) continue;
  console.error(`${why}: ${path}`);
  process.exit(1);
}
rmSync(out, { recursive: true, force: true });

/** Runs these compare tests, and ends the script with their failure if one fails. */
function compare(...args: string[]) {
  const env = { ...process.env, DRAW_BOARD: board, DRAW_FILE: directions, DRAW_OUT: out };
  const vitest = join(root, "node_modules", "vitest", "vitest.mjs");
  const run = [vitest, "run", "--config", "vitest.visual.config.ts", "--reporter=dot", ...args];
  const { status } = spawnSync(process.execPath, run, { cwd: root, env, stdio: "inherit" });
  if (status !== 0) process.exit(status ?? 1);
}

compare("tests/visual/compare", "-t", board);
if (!existsSync(sheet)) {
  // Not every test has its board in its name, and some put the board's name together, so go by the letters it starts with.
  const family = board.replace(/-.*/, "-");
  const tests = join(root, "tests", "visual");
  const files = readdirSync(tests).filter(
    (name) => /^compare-.*\.visual\.test\.ts$/.test(name) && readFileSync(join(tests, name), "utf8").includes(family),
  );
  if (files.length > 0) compare(...files.map((name) => `tests/visual/${name}`));
}
if (!existsSync(sheet)) {
  console.error(`No compare test opens the board ${board}. The boards are in docs/design/boards.`);
  process.exit(1);
}
process.stdout.write(`${sheet}\n`);
