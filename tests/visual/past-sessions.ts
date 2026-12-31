import type { PastSession } from "../../src/shared/ipc.js";

/** When the tests' sessions count from. */
export const now = Date.now();
/** Two earlier sessions, for a window that isn't new. */
export const past: PastSession[] = [
  {
    sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21",
    title: "Fix the Safari export button",
    cwd: "/Users/me/Projects/shop",
    lastModified: now - 2 * 3_600_000,
    gitBranch: "main",
    screens: 0,
    decisions: 1,
    repository: "/Users/me/Projects/shop",
    place: null,
  },
  {
    sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a22",
    title: "Tidy the dotfiles",
    cwd: "/Users/me/dotfiles",
    lastModified: now - 30 * 3_600_000,
    gitBranch: null,
    screens: 0,
    decisions: 0,
    repository: "/Users/me/dotfiles",
    place: null,
  },
];
