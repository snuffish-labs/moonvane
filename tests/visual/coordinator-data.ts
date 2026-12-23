import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import type { BridgeData } from "./bridge.js";

// What the CO boards draw: shop-web, whose items #4211, #4215 and #4220 a coordinator takes on.

const DAY = 24 * 3_600_000;
const now = Date.now();
const WEB = "/Users/me/code/shop-web";
const API = "/Users/me/code/shop-api";

/** What the CO boards ask of the coordinator. */
export const COORDINATE_GOAL =
  "Do #4211, #4215 and #4220 from the sprint. #4211 goes first if two collide. Get the upgrade through, a new lockfile is fine.";

const login: SessionInfo = {
  ...{ id: "1", title: "Login redirect loop", cwd: API, state: "running", startedAt: now - 2 * DAY },
};

/** What the session says on connecting: nothing runs in it, and the account's use of its two plan windows. */
const loginHello = {
  ...{ type: "hello", auth: "subscription", threadId: "login", messages: [], cards: [], openScreens: [] },
  ...{ context: { cwd: API, forkOf: null, sessionId: null }, busy: false, handover: null, stopped: false },
  settings: { model: null, effort: "high", mode: "default", models: [], readOnly: false },
  usage: {
    ...{ model: "claude-opus-5-5", context: null, costUsd: 0, turns: 1, lastTurnMs: null },
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    rateLimits: [
      { window: "five_hour", utilization: 12, resetsAt: (now + DAY / 12) / 1000, status: "allowed" },
      { window: "seven_day", utilization: 31, resetsAt: (now + 4 * DAY) / 1000, status: "allowed" },
    ],
  },
};

/** Home on shop-web before it has a coordinator (board CO-new). */
export const beforeCoordinator: BridgeData = {
  past: [
    {
      ...{ sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a80", title: "Sprint board cleanup", cwd: WEB },
      ...{ lastModified: now - 2 * DAY, gitBranch: "main", screens: 0, decisions: 0, repository: WEB },
    },
  ],
  sessions: [login],
  waiting: [],
  inbox: { state: "signed-out" },
  diffs: [],
  said: { "1": [loginHello] },
  folder: {
    ...{ branch: "main", uncommitted: 0, files: [], earlier: 6 },
    last: {
      ...{ sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a80", title: "Sprint board cleanup", at: now - 2 * DAY },
      ...{ result: "Closed work items no longer show on the board.", end: "done" },
    },
  },
};
