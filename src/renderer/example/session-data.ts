// The sessions that the demonstrations of starting and working in one begin with.

import type { TrustCard } from "@moonvane/core/protocol";
import type { SessionFolder } from "../../main/sessions/session-folder.js";
import type { BridgeData } from "./bridge.js";
import { cartFolder } from "./cart.js";
import { FOLDER, hello, start, started } from "./demo-data.js";

const now = Date.now();
const HOUR = 3_600_000;
const PROJECTS = "/Users/me/Projects";

/** What a session that has just started says: nothing was asked yet. */
export const blank = (cwd: string) => ({ ...hello(cwd, "", 0, false), messages: [] });

/** shop-web as New session shows it, without anything about a new worktree. */
export const shopWeb: SessionFolder = {
  ...cartFolder(now),
  uncommitted: 4,
  files: ["src/settings/Appearance.tsx", "src/settings/useSettings.ts", "src/theme.css"],
  cloud: { repository: "acme/shop-web", from: { branch: "main", ahead: 0 } },
};

/** Home as it opens with three sessions at work, four folders to start in, and the session that a start gives. */
export const home: BridgeData = {
  ...start,
  past: ["shop-web", "checkout-api", "docs-site", "dotfiles"].map((name, i) => ({
    ...{ sessionId: `0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2${i}`, title: name, cwd: `${PROJECTS}/${name}` },
    ...{ lastModified: now - (i * 11 + 1) * HOUR, gitBranch: "main", screens: 0, decisions: 0 },
    repository: `${PROJECTS}/${name}`,
    place: null,
  })),
  folder: shopWeb,
  starts: started,
  said: { ...start.said, [started.id]: [blank(FOLDER)] },
};

/** What shop-web would load of its own, before anyone trusted it. */
export const trust: TrustCard = {
  id: "trust",
  kind: "trust",
  cwd: FOLDER,
  settings: {
    files: [".claude/settings.json", "CLAUDE.md"],
    hooks: [
      { event: "After edits", matcher: null, command: "npm run lint" },
      { event: "Before Bash", matcher: null, command: "./scripts/guard.sh" },
    ],
    mcpServers: [{ name: "playwright", run: "npx @playwright/mcp" }],
    unreadable: [],
  },
};
