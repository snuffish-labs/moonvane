import { SAID_FLAG, type SaidBy, TURN_FLAG } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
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

const BRIEF: SaidBy = { who: "coordinator", label: "brief" };

/** The sessions the coordinator started, with each one's brief and the files it read for it. */
const members = [
  {
    title: "#4211 Date filter",
    brief:
      "Fix the date filter on the report list, work item #4211, with a test. You own reports/filters. Report when you are done or stuck.",
    files: ["filters.ts", "list.ts", "query.ts", "range.ts", "utc.ts", "filters.test.ts"],
  },
  {
    title: "#4215 Report export",
    brief:
      "Add a PDF export to the report list, work item #4215. You own reports/export. Report when you are done or stuck.",
    files: ["toolbar.tsx"],
  },
  {
    title: "#4220 Dependency upgrade",
    brief: "Upgrade the dependencies work item #4220 names. You own the manifest. Report when you are done or stuck.",
    files: ["package.json"],
  },
];

/** What a session at work says on connecting: the message it is on, and the files it read for it. */
function workingHello(id: string, message: UIMessage, files: readonly string[], fiveHour: number) {
  const read = files.flatMap((file): UIMessage["parts"] => [
    ...[{ type: "tool-call" as const, id: file, name: "Read", arguments: "", input: { file_path: file } }].map((c) => ({
      ...c,
      state: "input-complete" as const,
    })),
    { type: "tool-result", toolCallId: file, content: "", state: "complete" },
  ]);
  const [window, week] = loginHello.usage.rateLimits;
  return {
    ...loginHello,
    ...{ threadId: id, busy: true, context: { cwd: WEB, forkOf: null, sessionId: null } },
    messages: [message, { id: `${id}-answer`, role: "assistant", parts: read }],
    usage: { ...loginHello.usage, rateLimits: [{ ...window, utilization: fiveHour }, week] },
  };
}

/** Three sessions work on the briefs their coordinator gave them at `startedAt` (board CO-session). */
export function briefedSessions(startedAt: number): BridgeData {
  const asked = (id: string, content: string, by?: SaidBy): UIMessage => ({
    ...{ id, role: "user", parts: [{ type: "text", content }] },
    metadata: { [TURN_FLAG]: { startedAt }, ...(by ? { [SAID_FLAG]: by } : {}) },
  });
  const open = { cwd: WEB, state: "running" as const, startedAt };
  return {
    ...beforeCoordinator,
    sessions: [
      { ...open, id: "2", title: "Coordinator · shop-web", coordinator: { mode: null, model: null } },
      ...members.map(({ title }, i) => ({ ...open, id: String(i + 3), title })),
      login,
    ],
    said: {
      "1": [loginHello],
      "2": [workingHello("2", asked("goal", COORDINATE_GOAL), [], 14)],
      ...Object.fromEntries(
        members.map(({ brief, files }, i) => {
          const id = String(i + 3);
          return [id, [workingHello(id, asked(`${id}-brief`, brief, BRIEF), files, 14)]];
        }),
      ),
    },
  };
}
