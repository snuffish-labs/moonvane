// `npm run docs:screenshots` (plan D6c): copies the build's shots that `npm run compare` takes with each board's
// example data into the user guide, so the guide's pictures come from the build and can be made again after a change.

import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

/** The guide's pictures, from the board whose example data shows the view: Mocha for dark mode, Latte for light. */
const SHOTS = {
  "home.png": "First-mocha.png",
  "home-latte.png": "First-latte.png",
  "needs-you.png": "C-queue-mocha.png",
  "needs-you-latte.png": "C-queue-latte.png",
  "new-session.png": "C-new-mocha.png",
  "new-session-latte.png": "C-new-latte.png",
  "review.png": "V-Review-mocha.png",
  "review-latte.png": "V-Review-latte.png",
  "pr-inbox.png": "V-PRs-mocha.png",
  "pr-inbox-latte.png": "V-PRs-latte.png",
  "pr-review.png": "V-PR-mocha.png",
  "pr-review-latte.png": "V-PR-latte.png",
  "pr-chapters.png": "PRV-Chapters-mocha.png",
  "pr-chapters-latte.png": "PRV-Chapters-latte.png",
  "pr-threads.png": "PRD-Threads-mocha.png",
  "pr-threads-latte.png": "PRD-Threads-latte.png",
  "pr-iterations.png": "PRD-Iterations-mocha.png",
  "pr-iterations-latte.png": "PRD-Iterations-latte.png",
  "your-pr.png": "F-Author-mocha.png",
  "your-pr-latte.png": "F-Author-latte.png",
  "phase-done.png": "I-Phase-mocha.png",
  "phase-done-latte.png": "I-Phase-latte.png",
  "handoff.png": "I-Handoff-mocha.png",
  "handoff-latte.png": "I-Handoff-latte.png",
  "next-phase.png": "I-Next-mocha.png",
  "next-phase-latte.png": "I-Next-latte.png",
  "history.png": "V-History-mocha.png",
  "history-latte.png": "V-History-latte.png",
  "history-plans.png": "I-History-mocha.png",
  "history-plans-latte.png": "I-History-latte.png",
  "leader.png": "K-leader-mocha.png",
  "leader-latte.png": "K-leader-latte.png",
  "hints.png": "K-hints-mocha.png",
  "hints-latte.png": "K-hints-latte.png",
  "command-line.png": "K-command-mocha.png",
  "command-line-latte.png": "K-command-latte.png",
  "shortcuts.png": "V-Keys-mocha.png",
  "shortcuts-latte.png": "V-Keys-latte.png",
  "workspace.png": "Workspace-mocha.png",
  "workspace-latte.png": "Workspace-latte.png",
  "pane-keys.png": "Workspace-keys-mocha.png",
  "pane-keys-latte.png": "Workspace-keys-latte.png",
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
