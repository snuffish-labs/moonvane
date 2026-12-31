import {
  type ProposalCard,
  type QuestionCard,
  REPORT_TOOL,
  type RunningTask,
  SAID_FLAG,
  type SaidBy,
  TURN_FLAG,
  type TurnInfo,
} from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { Decided } from "../../shared/decided.js";
import { ENDED_ASKING, GOT_ANSWER, GOT_MESSAGE, LEFT_QUEUE, RUNS_AGAIN, STOPPED } from "../../shared/facts.js";
import { FOUND_CONFLICT } from "../../shared/forecast.js";
import { type LandingRow, type Why, wayOutOf } from "../../shared/landing.js";
import type { Rules } from "../../shared/rules.js";
import type { BridgeData } from "./bridge.js";
import { edit, read } from "./cart.js";

// What the CO boards draw: shop-web, whose items #4211, #4215 and #4220 a coordinator takes on.

const DAY = 24 * 3_600_000;
const MINUTE = 60_000;

// Read once: a run past midnight would otherwise open a board's window on the day after its data.
const TODAY = Date.now();

/** A time of the boards' made-up day, today. */
export const clockAt = (hours: number, minutes: number): number => new Date(TODAY).setHours(hours, minutes, 0, 0);

const now = clockAt(9, 0);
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
      { window: "five_hour", utilization: 12, resetsAt: (now + DAY / 4) / 1000, status: "allowed" },
      { window: "seven_day", utilization: 31, resetsAt: (now + 4 * DAY) / 1000, status: "allowed" },
    ],
  },
};

/** Home on shop-web, whose coordinator starts its sessions with other picks than home's (board CO-pick). */
export const withCoordinator = (): BridgeData => ({
  ...beforeCoordinator,
  folder: {
    ...{ branch: "main", uncommitted: 0, files: [], earlier: 6, last: null },
    ...beforeCoordinator.folder,
    coordinator: { folder: WEB, running: 2, mode: null, model: "sonnet" },
  },
});

/** Home on shop-web before it has a coordinator (board CO-new). */
export const beforeCoordinator: BridgeData = {
  past: [
    {
      ...{ sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a80", title: "Sprint board cleanup", cwd: WEB },
      ...{ lastModified: now - 2 * DAY, gitBranch: "main", screens: 0, decisions: 0, repository: WEB, place: null },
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

/** What shop-web's folder says to the strip over its coordinator. */
const worksIn = [{ branch: "main", remote: "Azure DevOps" }];

/** The coordinator's settings, as the overview's last card says them. */
function coordinating() {
  const sonnet = {
    value: "sonnet",
    displayName: "Sonnet",
    description: "",
    resolvedModel: null,
    efforts: ["low", "medium", "high"],
  };
  return {
    settings: { model: "sonnet", effort: "low", mode: "auto", models: [sonnet], readOnly: false, coordinator: true },
    usage: { ...loginHello.usage, model: "claude-sonnet-5-5" },
  };
}

/** What the coordinator, which sleeps, says on connecting. */
function coordinatorHello(percent: number) {
  const { settings, usage } = coordinating();
  const context = { cwd: WEB, forkOf: null, sessionId: null };
  return { threadId: "2", context, settings, usage: { ...usedFiveHours(percent), model: usage.model } };
}

const BRIEF: SaidBy = { who: "coordinator", label: "brief" };

/** The sessions the coordinator started, with each one's brief and the files it read for it. */
const members = [
  {
    title: "#4211 Date filter",
    link: "9f2c41d7",
    task: "Reading how the filter builds its query",
    turns: 3,
    branch: "lanes/4211-date-filter",
    brief:
      "Fix the date filter on the report list, work item #4211, with a test. You own reports/filters. Report when you are done or stuck.",
    files: ["filters.ts", "list.ts", "query.ts", "range.ts", "utc.ts", "filters.test.ts"],
  },
  {
    title: "#4215 Report export",
    link: "3b60ae15",
    task: "Choosing where the export button goes",
    turns: 3,
    branch: "lanes/4215-report-export",
    brief:
      "Add a PDF export to the report list, work item #4215. You own reports/export. Report when you are done or stuck.",
    files: ["toolbar.tsx"],
  },
  {
    title: "#4220 Dependency upgrade",
    link: "c81d07f2",
    task: "Running the install",
    turns: 2,
    branch: "lanes/4220-upgrades",
    brief: "Upgrade the dependencies work item #4220 names. You own the manifest. Report when you are done or stuck.",
    files: ["package.json"],
  },
];

/** The account's use, with `percent` of the 5-hour window gone. */
function usedFiveHours(percent: number) {
  const [window, week] = loginHello.usage.rateLimits;
  return { ...loginHello.usage, rateLimits: [{ ...window, utilization: percent }, week] };
}

/** What a session at work says on connecting: the message it is on, and the files it read for it. */
function workingHello(id: string, message: UIMessage, files: readonly string[]) {
  const read = files.flatMap((file): UIMessage["parts"] => [
    {
      ...{ type: "tool-call", id: file, name: "Read", arguments: "", input: { file_path: file } },
      state: "input-complete",
    },
    { type: "tool-result", toolCallId: file, content: "", state: "complete" },
  ]);
  return {
    ...loginHello,
    ...{ threadId: id, busy: true, context: { cwd: WEB, forkOf: null, sessionId: null } },
    messages: [message, { id: `${id}-answer`, role: "assistant", parts: read }],
    usage: usedFiveHours(14),
  };
}

const WAKES = {
  ended: {
    ...{ at: clockAt(8, 58), headline: "#4220 ended a turn", more: 0 },
    text: `08:58 [#4220 Dependency upgrade](session:c81d07f2) ended a turn. Its task: “Upgrade the dependencies”. Its last answer: “The new versions are in the manifest. I run the install next.”`,
    answer: `Three sessions are working. Nothing needs you.

- [#4211 Date filter](session:9f2c41d7) is reading how the filter builds its query.
- [#4215 Report export](session:3b60ae15) is choosing where the export button goes.
- [#4220 Dependency upgrade](session:c81d07f2) is running the install.`,
  },
  card: {
    ...{ at: clockAt(9, 30), headline: "#4211 put up a question card", more: 0 },
    text: "09:30 [#4211 Date filter](session:9f2c41d7) put up a question card for the person: “Should the end date be included?” Options: “Include it”, “Keep it as it is”.",
    answer: `#4211 waits for your answer. The other two are working.

- [#4211 Date filter](session:9f2c41d7) asks you: “Should the end date be included?”
  A question card · since 09:30 · I have no tool that answers a card`,
  },
};

/** The coordinator's conversation: you started its three sessions at 08:41, then each of `wakes` woke it. */
function conversation(wakes: readonly Wake[]): UIMessage[] {
  const goalAt = { startedAt: clockAt(8, 39), endedAt: clockAt(8, 40), end: "done" as const };
  const startedAt = clockAt(8, 41);
  return [
    { ...asked("goal", COORDINATE_GOAL, goalAt) },
    {
      ...{ id: "goal-answer", role: "assistant" },
      parts: [
        { type: "text", content: "Three sessions, each in a worktree of its own. Nothing has started." },
        {
          ...{ type: "tool-call", id: "start", name: "mcp__moonvane-coordinator__start_sessions", arguments: "" },
          ...{ input: { sessions: proposal.sessions.map((s) => ({ ...s, folder: WEB })) }, state: "input-complete" },
        },
        {
          ...{ type: "tool-result", toolCallId: "start", state: "complete" },
          content: JSON.stringify({
            startedAt,
            sessions: members.map(({ link, title }) => ({ id: link, name: title })),
          }),
        },
        { type: "text", content: "All three have started." },
      ],
    },
    ...wakes.flatMap(({ text, answer, decided = [], ...wake }): UIMessage[] => {
      const id = `wake-${wake.at}`;
      const turn = { startedAt: wake.at, endedAt: wake.at + MINUTE / 3, end: "done" as const };
      return [
        asked(id, text, turn, { who: "moonvane", label: "wake", wake: { ...wake, sent: wake.at } }),
        {
          ...{ id: `${id}-answer`, role: "assistant" },
          parts: [
            ...decided.flatMap((d) =>
              did(d, "mcp__moonvane-coordinator__message_session", {}, JSON.stringify({ decision: d, at: wake.at })),
            ),
            { type: "text", content: answer },
          ],
        },
      ];
    }),
  ];
}

/** A message that started a turn, by you or by who `by` says. */
const asked = (id: string, content: string, turn: TurnInfo, by?: SaidBy): UIMessage => ({
  ...{ id, role: "user", parts: [{ type: "text", content }] },
  metadata: { [TURN_FLAG]: turn, ...(by ? { [SAID_FLAG]: by } : {}) },
});

/** Three sessions work on the briefs their coordinator gave them at 08:41 (boards CO-session and CO-working). */
export function briefedSessions(): BridgeData {
  const startedAt = clockAt(8, 41);
  const open = { cwd: WEB, state: "running" as const, startedAt };
  return {
    ...beforeCoordinator,
    sessions: [
      {
        ...open,
        id: "2",
        title: "Coordinator · shop-web",
        link: "5e0a94b1",
        coordinator: { mode: null, model: null },
        tokens: 5000,
        wakes: 2,
      },
      ...members.map(({ title, link, task, turns, branch }, i) => ({
        ...{ ...open, id: String(i + 3), title, link, task, turns, startedBy: "2", begunAt: startedAt },
        branch: { name: branch, pushed: false },
      })),
      login,
    ],
    worksIn,
    workspaces: [
      { id: "w1", root: { kind: "pane", id: "p1", tabs: ["2", "3", "4", "5"], active: "2" }, focus: "2" },
      { id: "w2", root: { kind: "pane", id: "p2", tabs: ["1"], active: "1" }, focus: "1" },
    ],
    said: {
      "1": [loginHello],
      "2": [{ ...loginHello, ...coordinatorHello(14), messages: conversation([WAKES.ended]) }],
      ...Object.fromEntries(
        members.map(({ brief, files }, i) => {
          const id = String(i + 3);
          return [id, [workingHello(id, asked(`${id}-brief`, brief, { startedAt }, BRIEF), files)]];
        }),
      ),
    },
  };
}

const PHASES = [
  { name: "Map the report list", steps: ["Read how the list builds its rows", "Write down what a PDF needs of them"] },
  { name: "PDF service", steps: ["Make the PDF from the list's rows", "Test it with an empty list and a long one"] },
  { name: "Export button", steps: ["Put Export in the toolbar", "Hand it the filter"] },
  { name: "Long reports", steps: ["Split a report over pages, with a header on each"] },
  { name: "Clean up", steps: ["Take out the old CSV code", "Update the guide"] },
];

/** #4215 is on the third phase of its plan of five (board CO-plan). */
export function runsPlan(): BridgeData {
  const before = briefedSessions();
  const wake = {
    ...WAKES.ended,
    answer: WAKES.ended.answer.replace(
      "is choosing where the export button goes.",
      "is on phase 3 of 5, the export button.",
    ),
  };
  const file = "docs/plans/report-export.md";
  return {
    ...before,
    sessions: before.sessions.map((s) => (s.link === "3b60ae15" ? { ...s, turns: 4 } : s)),
    said: { ...before.said, "2": [{ ...loginHello, ...coordinatorHello(14), messages: conversation([wake]) }] },
    plans: {
      "4": {
        ...{ file, path: `${WEB}-4215/${file}`, title: "#4215 Report export", error: null },
        phases: PHASES.map(({ name }, i) => ({ number: i + 1, name, done: i < 2 })),
        current: 3,
        handoffs: [1, 2].map((number) => ({ number, file: `/handoffs/${number}.md`, tokens: number * 100_000 })),
      },
    },
  };
}

type Hello = Omit<ReturnType<typeof workingHello>, "messages"> & { messages: UIMessage[] };

/** #4211's tests and #4215's dev server run on after their turns, and #4220 is in a turn (board CO-still-runs). */
export function stillRunning(): BridgeData {
  const before = briefedSessions();
  const said = before.said as Record<string, Hello[]>;
  const answers: Record<string, { endedAt: number; words: string; runs: RunningTask }> = {
    "3": {
      endedAt: clockAt(8, 54),
      words:
        "The end date is included now, with a test for it. The full test run is still going, and I report when it ends.",
      runs: { id: "tests", kind: "shell", description: "Run the full tests", startedAt: clockAt(8, 54) },
    },
    "4": {
      endedAt: clockAt(8, 52),
      words: "The export button is in the toolbar. The dev server is up at localhost:5173, so you can try it.",
      runs: { id: "dev", kind: "shell", description: "Start the dev server", startedAt: clockAt(8, 52), server: true },
    },
  };
  const done = (id: string, hello: Hello) => {
    const its = answers[id];
    const [brief, answer] = hello.messages;
    if (!its || !brief || !answer) return hello;
    const turn: TurnInfo = { startedAt: clockAt(8, 41), endedAt: its.endedAt, end: "done" };
    return {
      ...hello,
      busy: false,
      messages: [
        { ...brief, metadata: { ...brief.metadata, [TURN_FLAG]: turn } },
        { ...answer, parts: [...answer.parts, { type: "text", content: its.words }] },
      ],
    };
  };
  return {
    ...before,
    sessions: before.sessions.map((s) => {
      const its = answers[s.id];
      return its ? { ...s, activeAt: its.endedAt, background: [its.runs] } : s;
    }),
    said: Object.fromEntries(Object.entries(said).map(([id, hellos]) => [id, hellos.map((h) => done(id, h))])),
  };
}

/** The three work, and two more wait for a place: one in the queue, and one that couldn't start at its turn. */
export function queuedSessions(): BridgeData {
  const before = briefedSessions();
  const queued = { cwd: WEB, state: "queued" as const, startedAt: 0, startedBy: "2", begunAt: clockAt(8, 41) };
  const branch = (name: string) => ({ name, pushed: false });
  return {
    ...before,
    sessions: [
      ...before.sessions,
      {
        ...{ ...queued, id: "6", title: "Fix build 1223.4", link: "5f0e9a64", branch: branch("lanes/build-1223-4") },
        brief:
          "Build 1223.4 on main fails in the test step. Read its log, fix what broke it, and add a test.\n\nYou own ci: change nothing else. Report when you are done or stuck.",
      },
      {
        ...{ ...queued, id: "7", title: "#4231 Totals", link: "77aa01c3", branch: branch("lanes/4231-totals") },
        brief:
          "Show a total under each column, work item #4231.\n\nYou own reports/totals: change nothing else. Report when you are done or stuck.",
        error: "There is already a branch lanes/4231-totals.",
      },
    ],
    workspaces: [
      { id: "w1", root: { kind: "pane", id: "p1", tabs: ["2", "3", "4", "5", "6", "7"], active: "2" }, focus: "2" },
      { id: "w2", root: { kind: "pane", id: "p2", tabs: ["1"], active: "1" }, focus: "1" },
    ],
  };
}

const proposal: ProposalCard = {
  ...{ id: "proposal", kind: "proposal", mode: null, model: null },
  sessions: [
    {
      ...{ folder: WEB, name: "#4211 Date filter", brief: "Fix the date filter on the report list, with a test." },
      ...{ owns: "reports/filters", branch: "lanes/4211-date-filter" },
    },
    {
      ...{ folder: WEB, name: "#4215 Report export", brief: "Add a PDF export to the report list." },
      ...{ owns: "reports/export · may read reports/list", branch: "lanes/4215-report-export" },
    },
    {
      folder: WEB,
      ...{ name: "#4220 Dependency upgrade", brief: "Upgrade the dependencies the work item names. Tests must pass." },
      ...{ owns: "the manifest and the lockfile", branch: "lanes/4220-upgrades" },
    },
  ],
};

/** The same three, with #4215 in a second repository (board CO-two). */
export function twoRepositories(): BridgeData {
  const before = briefedSessions();
  return {
    ...before,
    sessions: before.sessions.map((s) => ({
      ...s,
      ...(s.coordinator ? { folders: [API] } : {}),
      ...(s.title?.startsWith("#4215") ? { startedIn: API } : {}),
    })),
    worksIn: [...worksIn, { branch: "main", remote: "GitHub" }],
  };
}

/** The reports page as a picture you sent, with `over` on it: drawn in code, so it needs no file. */
const reportsPage = (over: string) => ({
  mimeType: "image/svg+xml",
  data: btoa(
    `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" font-family="sans-serif" font-size="15" fill="#223">` +
      `<path fill="#f6f7f9" d="M0 0h640v400H0z"/><text x="28" y="48" font-size="24" font-weight="700">Reports</text>` +
      `<path fill="#fff" stroke="#ccd" d="M28 78h584v276H28zM28 124h584M28 170h584M28 216h584M28 262h584M28 308h584"/>` +
      ["Report", "Sales by day", "Refunds", "Stock on hand", "Late orders", "New customers"]
        .map((name, row) => `<text x="44" y="${106 + row * 46}">${name}</text>`)
        .join("") +
      `<path fill="#fff" stroke="#99a" d="M452 20h160v36H452z"/><text x="466" y="43">Dates: 1 to 28 Dec</text>${over}</svg>`,
  ),
});

const pictures = [
  reportsPage(
    `<path fill="#fff" stroke="#456" stroke-width="2" d="M342 62h270v124H342z"/><text x="360" y="98">From 1 Dec 2026</text><text x="360" y="146">To 28 Dec 2026</text>`,
  ),
  reportsPage(
    `<g fill="none" stroke="#d20f39" stroke-width="6" stroke-linecap="round"><path d="M150 18q-22 22 4 42q70 12 126-2q18-22-6-40q-60-12-124 0M330 150L250 78l6 30M250 78l30 4"/></g><text x="180" y="47" font-size="20" font-weight="700" fill="#d20f39">Export</text>`,
  ),
];

/** The coordinator proposes its first three sessions, which wait for Start (board CO-proposes). */
export const proposesSessions = (): BridgeData => proposes(proposal, [{ type: "text", content: COORDINATE_GOAL }]);

/** The same three, with #4215 in five phases (board CO-proposes-plan). */
export const proposesPlan = (): BridgeData =>
  proposes(
    {
      ...{ ...proposal, phaseEnd: "auto" },
      sessions: proposal.sessions.map((s) => (s.name.startsWith("#4215") ? { ...s, phases: PHASES } : s)),
    },
    [{ type: "text", content: COORDINATE_GOAL }],
  );

/** The same three, with a picture each for the two that you sent one about (board CO-pictures). */
export function proposesPictures(): BridgeData {
  const briefs = [
    "The filter's menu covers the first two rows of the report list. Move it so every row stays in sight, with a test.",
    "Add a PDF export. Its button goes to the right of the Reports heading, where the person drew it.",
  ];
  const sessions = proposal.sessions.map((s, i) => {
    const brief = briefs[i];
    return brief ? { ...s, brief, images: [i + 1] } : s;
  });
  const words =
    "#4211: the filter covers the first two reports, as in the first picture. #4215: put Export where I drew it. #4220 as the item says.";
  return proposes({ ...proposal, sessions, images: pictures.map((p, i) => ({ ...p, number: i + 1 })) }, [
    { type: "text", content: words },
    ...pictures.map(({ mimeType, data }): UIMessage["parts"][number] => ({
      type: "image",
      source: { type: "data", mimeType, value: data },
    })),
  ]);
}

function proposes(card: ProposalCard, words: UIMessage["parts"]): BridgeData {
  const startedAt = clockAt(8, 38);
  const goal: UIMessage = {
    ...{ id: "goal", role: "user", parts: words },
    metadata: { [TURN_FLAG]: { startedAt } },
  };
  const answer: UIMessage = {
    ...{ id: "answer", role: "assistant" },
    parts: [
      { type: "text", content: "Three sessions, each in a worktree of its own. Nothing has started." },
      {
        ...{ type: "tool-call", id: "start", name: "mcp__moonvane-coordinator__start_sessions", arguments: "" },
        ...{ input: { sessions: card.sessions.map((s) => ({ ...s, folder: WEB })) }, state: "input-complete" },
      },
    ],
  };
  const context = { cwd: WEB, forkOf: null, sessionId: null };
  return {
    ...beforeCoordinator,
    sessions: [
      {
        ...{ id: "2", title: "Coordinator · shop-web", cwd: WEB, state: "running", startedAt },
        link: "5e0a94b1",
        coordinator: { mode: null, model: null },
        tokens: 3000,
      },
      login,
    ],
    worksIn,
    waiting: [{ sessionId: "2", card, since: clockAt(8, 39) }],
    said: {
      "1": [loginHello],
      "2": [
        {
          ...{ ...loginHello, ...coordinating(), threadId: "2", busy: true, context },
          ...{ messages: [goal, answer], cards: [card] },
        },
      ],
    },
  };
}

/** What #4211 asks you at 09:30. */
export const endDate: QuestionCard = {
  ...{ id: "end-date", kind: "question" },
  questions: [
    {
      ...{ question: "Should the end date be included?", header: "End date", multiSelect: false },
      options: [
        { label: "Include it", description: "A filter that ends on the 31st shows reports from the 31st." },
        { label: "Keep it as it is", description: "The filter ends at midnight before the end date." },
      ],
    },
  ],
};

/** #4211 has a question for you, which woke the coordinator (boards CO-card and CO-needs-card). */
export function sessionAsks(): BridgeData {
  const before = briefedSessions();
  const { sessions, said } = before;
  return {
    ...before,
    sessions: sessions.map((s) =>
      s.id === "2" ? { ...s, tokens: 9000, wakes: 3 } : s.id === "3" ? { ...s, turns: 4 } : s,
    ),
    waiting: [{ sessionId: "3", card: endDate, since: clockAt(9, 30) }],
    said: {
      ...said,
      "2": [{ ...loginHello, ...coordinatorHello(19), messages: conversation([WAKES.ended, WAKES.card]) }],
    },
  };
}

/** With the ids of what the coordinator decided without you in it. */
type Wake = (typeof WAKES)["card"] & { decided?: readonly string[]; closedAt?: number };

/** A wake by one fact about a session, by its number, and what the coordinator answered. */
function wakeAt(at: number, number: string, what: string, answer: string): Wake {
  const member = members.find((m) => m.title.startsWith(number));
  const link = `[${member?.title}](session:${member?.link})`;
  return { at, headline: `${number}${what}`, more: 0, text: `${clock(at)} ${link}${what}.`, answer };
}

const clock = (at: number) => new Date(at).toLocaleTimeString("sv-SE", { timeStyle: "short" });

/** The boards draw no wake for your answer at 09:34 nor for your reply at 12:44, so a later wake tells both. */
const ANSWERED = `09:34 [#4211 Date filter](session:9f2c41d7) ${GOT_ANSWER}: “Should the end date be included?” “Include it”`;
const REPLIED = `12:44 [#4215 Report export](session:3b60ae15) ${GOT_MESSAGE}: “Yes, add it. Pin the version.”`;
const ASKED = `12:40 [#4215 Report export](session:3b60ae15) ${ENDED_ASKING}: “The PDF library is not in the project. Should I add it?”.`;

/** Nor one for you starting #4215 again at 13:47, the day before the boards that tell it. */
const ranAgain = (stopped: number) =>
  `${new Date(stopped).toLocaleDateString("sv-SE")} 13:47 [#4215 Report export](session:3b60ae15) ${RUNS_AGAIN}.`;

const after = (fact: string, wake: Wake): Wake => ({ ...wake, text: `${fact}\n${wake.text}` });

/** The day's wakes until noon, as the boards of a coordinator that stopped fold them. */
const MORNING: readonly Wake[] = [
  { ...WAKES.ended, answer: "Three sessions were working. Nothing needed you." },
  { ...WAKES.card, answer: "#4211 waited for your answer." },
  {
    ...after(
      ANSWERED,
      wakeAt(
        clockAt(11, 48),
        "#4220",
        " reported that it is done",
        "One was ready for you to review and two were working.",
      ),
    ),
    decided: ["branch", "lockfile"],
  },
  {
    ...wakeAt(clockAt(12, 40), "#4215", " ended a turn with a question", "#4215 asked something I may not answer."),
    text: ASKED,
  },
];

const OVERLOADED = "API Error: 529 overloaded_error";
const TOOK_UP = { ...wakeAt(clockAt(13, 2), "#4215", " took up your reply", OVERLOADED), text: REPLIED };

/** The coordinator's conversation to 13:02, when its request failed for the third time. */
function untilItStopped(): UIMessage[] {
  const messages = conversation([...MORNING, TOOK_UP]);
  const [wake, answer] = messages.slice(-2);
  if (!wake || !answer) return messages;
  const at = TOOK_UP.at;
  const turn: TurnInfo = { startedAt: at, endedAt: at, end: "error", error: OVERLOADED, tries: 3 };
  return [...messages.slice(0, -2), { ...wake, metadata: { ...wake.metadata, [TURN_FLAG]: turn } }, answer];
}

/** #4220 as it stands once its work is done. */
const upgradeDone: Partial<SessionInfo> = {
  ...{ done: true, checked: { tests: "passed", count: 318 }, workLeft: { commits: 2, files: 0 }, turns: 5 },
  sinceLooked: { added: 12, removed: 9, turns: 5, at: now },
};

/** #4211 as it stands once its work is done. */
const filterDone: Partial<SessionInfo> = {
  ...{ done: true, checked: { tests: "passed", count: 321 }, workLeft: { commits: 3, files: 0 }, turns: 9 },
  sinceLooked: { added: 96, removed: 31, turns: 6, at: now },
};

/** `before` with each session's info changed by id. */
const changed = (before: BridgeData, by: Record<string, Partial<SessionInfo>>): SessionInfo[] =>
  before.sessions.map((s) => ({ ...s, ...by[s.id] }));

/** What a session that waits for a message says on connecting, after `messages`. */
const restingHello = (id: string, percent: number, messages: UIMessage[] = []) => ({
  ...loginHello,
  ...{ threadId: id, context: { cwd: WEB, forkOf: null, sessionId: null }, messages },
  usage: usedFiveHours(percent),
});

/** The coordinator's request failed at 13:02, and its sessions go on without it (board CO-stopped). #4215 starts to work once the page has it say so. */
export function coordinatorStopped(): BridgeData {
  const before = briefedSessions();
  return {
    ...before,
    sessions: changed(before, {
      "2": { tokens: 46_000, wakes: 15, error: OVERLOADED, stoppedAt: TOOK_UP.at },
      "3": { task: "Writing tests", turns: 6, sinceLooked: { added: 84, removed: 31, turns: 3, at: now } },
      "4": { task: "Adding the PDF library", turns: 11, sinceLooked: { added: 164, removed: 14, turns: 8, at: now } },
      "5": upgradeDone,
    }),
    said: {
      ...before.said,
      "2": [{ ...loginHello, ...coordinatorHello(58), messages: untilItStopped() }],
      "4": [restingHello("4", 58)],
      "5": [restingHello("5", 58)],
    },
  };
}

const EDITED = ["package.json", "export.ts", "pdf.ts", "toolbar.tsx", "list.tsx", "pages.ts", "export.test.ts"];

/** #4215's conversation to 13:45, when its Claude Code ended after 14 turns. */
function untilItEnded(): UIMessage[] {
  const done = (at: number, minutes: number): TurnInfo => ({
    startedAt: at - minutes * MINUTE,
    endedAt: at,
    end: "done",
  });
  const call = (id: string, name: string, input: object): UIMessage["parts"] => [
    { ...{ type: "tool-call", id, name, arguments: "", input }, state: "input-complete" },
    { type: "tool-result", toolCallId: id, content: "", state: "complete" },
  ];
  /** An answer after as many steps, `edits` of them edits of files. */
  const answer = (id: string, text: string, steps: number, edits: number): UIMessage => ({
    ...{ id, role: "assistant" },
    parts: [
      ...EDITED.slice(0, edits).flatMap((f) =>
        call(`${id}-${f}`, "Edit", { file_path: f, old_string: "", new_string: "a" }),
      ),
      ...Array.from({ length: steps - edits }, (_, i) =>
        call(`${id}-${i}`, "Read", { file_path: `list-${i}.ts` }),
      ).flat(),
      { type: "text", content: text },
    ],
  });
  const lines = (count: number, word: string) => Array.from({ length: count }, (_, i) => `${word} ${i}`).join("\n");
  const last: TurnInfo = { startedAt: clockAt(13, 22), endedAt: clockAt(13, 45), end: "error" };
  return [
    asked("brief", members[1]?.brief ?? "", done(clockAt(8, 41), 125), BRIEF),
    answer("placed", "The export button goes in the list's toolbar.", 6, 3),
    asked(
      ...(["decided", "Build on #4211's branch, lanes/4211-date-filter. You both change the report list."] as const),
      ...([done(clockAt(10, 50), 110), { who: "coordinator", label: "decided without you" }] as const),
    ),
    answer("asked", "The PDF library is not in the project. Should I add it?", 8, 0),
    asked("yes", "Yes, add it. Pin the version.", done(clockAt(12, 44), 38)),
    answer("pinned", "The PDF library is added and pinned.", 5, 5),
    asked("rebase", "Rebase on lanes/4220-upgrade before you go on. #4220 goes first.", last, {
      ...{ who: "coordinator", label: "your answer", answered: clockAt(13, 22) },
    }),
    {
      ...{ id: "rebasing", role: "assistant" },
      parts: [
        ...EDITED.flatMap((file_path, i) =>
          call(`edit-${file_path}`, "Edit", {
            ...{ file_path, old_string: lines(2, "old"), new_string: lines(i === 0 ? 26 : 23, "new") },
          }),
        ),
        ...call("install", "Bash", { command: "npm install" }),
      ],
    },
  ];
}

/** The merge forecast found at 13:20 what #4215 and #4220 changed in the same lines, after you started the coordinator again. */
const CONFLICT: Wake = {
  ...{ at: clockAt(13, 20), headline: FOUND_CONFLICT, more: 0 },
  text: "13:20 [#4215 Report export](session:3b60ae15) and [#4220 Dependency upgrade](session:c81d07f2) would conflict if both were merged now, in “package.json”",
  answer: "",
};

/** The coordinator's conversation to then, with `later` wakes after it. */
function withConflict(...later: Wake[]): UIMessage[] {
  const again = { at: clockAt(13, 6), error: OVERLOADED, tries: 3 };
  const by = { who: "moonvane", label: "wake", wake: wakeOf(CONFLICT), again };
  const [found, answer, ...rest] = conversation([CONFLICT, ...later]).slice(2);
  if (!found || !answer) return untilItStopped();
  const first = { answeredAt: clockAt(13, 22), word: "0a1b2c3d", answer: "#4220 first, #4215 rebases" };
  const parts: UIMessage["parts"] = [
    { type: "text", content: "#4215 and #4220 would conflict. Which gives way?" },
    ...did("ask", "mcp__moonvane-coordinator__ask_user", {}, JSON.stringify(first)),
    { type: "text", content: "Told #4215 to rebase on #4220's branch." },
  ];
  return [
    ...untilItStopped(),
    { ...found, metadata: { ...found.metadata, [SAID_FLAG]: by } },
    { ...answer, parts },
    ...rest,
  ];
}

/** What it asks you about that. */
const manifest: QuestionCard = {
  ...{ id: "manifest", kind: "question", coordinator: true },
  questions: [
    {
      ...{ question: "Both changed the manifest. Which one rebases on the other?", header: "Manifest" },
      multiSelect: false,
      options: [
        {
          label: "#4220 first, #4215 rebases",
          description: "The upgrade lands as it is. #4215 adds its PDF library on top.",
        },
        { label: "#4215 first, #4220 rebases", description: "#4220 runs its upgrade again over the new library." },
        { label: "Leave both", description: "Neither changes. You sort it out when they land." },
      ],
    },
  ],
};

/** The coordinator asks which of the two gives way (board CO-conflict). #4215 starts to work once the page has it say so. */
export function asksWhichFirst(): BridgeData {
  const before = briefedSessions();
  const PARTED = "5d1e0c7a9b3f4e2d8c6a7b1f0e9d3c5b2a4f6e81";
  const clash = (session: string) => ({ wouldConflict: [{ session, files: ["package.json"], parted: PARTED }] });
  // It waits in the middle of that turn, so without the turn's end and its answer.
  const wake = withConflict()
    .slice(-2, -1)
    .map((m) => ({ ...m, metadata: { ...m.metadata, [TURN_FLAG]: { startedAt: CONFLICT.at } } }));
  const asking: UIMessage = {
    ...{ id: "which-first", role: "assistant" },
    parts: [
      {
        type: "text",
        content: `#4215 and #4220 would conflict. Which gives way?

#4215 added the PDF library to the manifest, and #4220's upgrade changed the same lines. You gave an order for #4211, and none for these two. Both keep working until you answer.`,
      },
      {
        ...{ type: "tool-call", id: "ask", name: "mcp__moonvane-coordinator__ask_user", arguments: "" },
        ...{ input: {}, state: "input-complete" },
      },
    ],
  };
  return {
    ...before,
    sessions: changed(before, {
      "2": { tokens: 52_000, wakes: 17 },
      "3": { task: "Writing tests", turns: 6, sinceLooked: { added: 84, removed: 31, turns: 3, at: now } },
      "4": {
        ...{ task: "Adding the PDF library", turns: 11, ...clash("5") },
        sinceLooked: { added: 164, removed: 14, turns: 8, at: now },
      },
      "5": { ...upgradeDone, ...clash("4") },
    }),
    waiting: [{ sessionId: "2", card: manifest, since: CONFLICT.at }],
    said: {
      ...before.said,
      "2": [
        {
          ...{ ...loginHello, ...coordinatorHello(63), busy: true, cards: [manifest] },
          messages: [...untilItStopped(), ...wake, asking],
        },
      ],
      "4": [restingHello("4", 63)],
      "5": [restingHello("5", 63)],
    },
  };
}

/** The wake for #4215's process that ended. */
const itStopped = (at: number, answer: string): Wake => ({
  ...wakeAt(at, "#4215", "'s process ended", answer),
  text: `${clock(at)} [#4215 Report export](session:3b60ae15) ${STOPPED}. “claude exited with code 137” It was 14 turns in; its work is in lanes/4215-report-export; 3 files not committed.`,
});

/** #4215's process ended at 13:45, which woke the coordinator (boards CO-session-stopped and CO-session-ended). */
export function sessionStopped(): BridgeData {
  const before = briefedSessions();
  const stopped = itStopped(
    clockAt(13, 45),
    `#4215 stopped with an error. The other two are done.

- [#4215 Report export](session:3b60ae15) stopped: the session's process ended.
  14 turns in · its work is in lanes/4215-report-export · 3 files not committed
- [#4211 Date filter](session:9f2c41d7) is done. Tests ran after the last edit, 321 passed.
  ↑ 3 commits not pushed`,
  );
  return {
    ...before,
    sessions: changed(before, {
      "2": { tokens: 57_000, wakes: 19 },
      "3": filterDone,
      "4": {
        ...{ error: "claude exited with code 137", stoppedAt: stopped.at, turns: 14 },
        workLeft: { commits: 0, files: 3 },
      },
      "5": upgradeDone,
    }),
    said: {
      ...before.said,
      "2": [
        {
          ...{ ...loginHello, ...coordinatorHello(71) },
          messages: withConflict(stopped),
        },
      ],
      "3": [restingHello("3", 71)],
      "4": [{ ...restingHello("4", 71, untilItEnded()), stopped: true }],
      "5": [restingHello("5", 71)],
    },
  };
}

/** #4215's worktree was removed outside MoonVane while that was closed, and its branch is still there (board CO-folder-gone). */
export function folderGone(): BridgeData {
  const before = sessionStopped();
  const branch = { name: "lanes/4215-report-export", pushed: false };
  const place = "worktrees/shop-web-1a2b3c4d/lanes-4215-report-export";
  return {
    ...before,
    sessions: before.sessions.map((s) => {
      const { workLeft, exitCode, ...info } = s;
      if (s.id !== "4") return s;
      const gone = { atLaunch: true, lost: { place, commits: 3 } } as const;
      return { ...info, branch, state: "stopped", stoppedAt: clockAt(13, 44), folderGone: gone };
    }),
  };
}

/** MoonVane opened at 13:45 and made the folders of all three sessions again, which were removed while it was closed (board CO-folders-back). */
export function foldersBack(): BridgeData {
  const before = briefedSessions();
  const at = clockAt(13, 45);
  const made = "is back in its folder, made again from its branch.";
  const opened: Wake = {
    ...{ at, headline: "MoonVane opened", closedAt: clockAt(13, 44), more: 0 },
    text: "13:45 MoonVane opened. The person had quit it at 13:44, so it was closed for a minute.",
    answer: `MoonVane restarted, and all three sessions are back.

- [#4215 Report export](session:3b60ae15) ${made}
  its pull request is open, and CI runs
- [#4211 Date filter](session:9f2c41d7) ${made}
  its pull request conflicts with main
- [#4220 Dependency upgrade](session:c81d07f2) ${made} It was already done.`,
  };
  const back = (turns: number) => ({ turns, folderBack: true as const, activeAt: at, startedAt: at });
  return {
    ...before,
    sessions: changed(before, { "2": { tokens: 57_000, wakes: 19 }, "3": back(9), "4": back(14), "5": back(4) }),
    said: {
      ...before.said,
      "2": [{ ...{ ...loginHello, ...coordinatorHello(71) }, messages: withConflict(opened) }],
      ...Object.fromEntries(["3", "4", "5"].map((id) => [id, [restingHello(id, 71)]])),
    },
  };
}

const wakeOf = ({ at, headline, more }: Wake) => ({ at, headline, more, sent: at });

/**
 * #4215 works again, and you asked for a fix of build 1223.4 at 14:08 with the 5-hour window at 80% (board CO-limit).
 * With `raised` you let it start at 14:11 by Raise for today (board CO-limit-raised).
 */
export function windowFull(raised: boolean): BridgeData {
  const before = sessionStopped();
  const used = raised ? 81 : 80;
  const build = raised
    ? `Fix build 1223.4 is working.

- [Fix build 1223.4](session:5f0e9a64) is reading the build log.
  owns ci · branch lanes/build-1223-4
- [#4215 Report export](session:3b60ae15) is checking what was left uncommitted.`
    : `The brief is written. It can't start yet.

- [Fix build 1223.4](session:5f0e9a64) waits for the window.
  owns ci · branch lanes/build-1223-4
- [#4215 Report export](session:3b60ae15) is checking what was left uncommitted.`;
  const brief = "Build 1223.4 on main fails in the test step. Read its log and fix what broke it.\n\nYou own ci.";
  const [its] = (before.said?.["2"] ?? []) as { messages: UIMessage[] }[];
  const askedAt = { startedAt: clockAt(14, 8), endedAt: clockAt(14, 9), end: "done" as const };
  const usage = { ...usedFiveHours(used), model: "claude-sonnet-5-5" };
  return {
    ...before,
    limits: {
      ...{ sessions: 3, turns: 40, dollars: 30, spentUp: {}, share: 80, raisedAt: raised ? clockAt(14, 10) : null },
      window: { used, resetsAt: clockAt(15, 0) },
    },
    sessions: [
      ...changed(briefedSessions(), {
        "2": { tokens: 63_000, wakes: 21 },
        "3": filterDone,
        "4": {
          ...{ task: "Checking what was left uncommitted", turns: 16, workLeft: { commits: 0, files: 3 } },
          sinceLooked: { added: 188, removed: 20, turns: 2, at: now },
        },
        "5": upgradeDone,
      }).filter((s) => s.id !== "1"),
      {
        ...{ id: "6", title: "Fix build 1223.4", cwd: WEB, startedBy: "2", link: "5f0e9a64" },
        branch: { name: "lanes/build-1223-4", pushed: false },
        ...(raised
          ? {
              state: "running",
              startedAt: clockAt(14, 11),
              begunAt: clockAt(14, 11),
              task: "Reading the build log",
              turns: 1,
            }
          : { state: "queued", startedAt: clockAt(14, 9), begunAt: clockAt(14, 9), brief }),
      },
      login,
    ],
    workspaces: [
      { id: "w1", root: { kind: "pane", id: "p1", tabs: ["2", "3", "4", "5", "6"], active: "2" }, focus: "2" },
      { id: "w2", root: { kind: "pane", id: "p2", tabs: ["1"], active: "1" }, focus: "1" },
    ],
    said: {
      ...before.said,
      "2": [
        {
          ...{ ...its, usage },
          messages: [
            ...(its?.messages ?? []),
            asked("build", "Also fix build 1223.4 on main.", askedAt),
            { id: "build-answer", role: "assistant", parts: [{ type: "text", content: build }] },
          ],
        },
      ],
      "3": [restingHello("3", used)],
      "4": [{ ...restingHello("4", used), busy: true }],
      "5": [restingHello("5", used)],
      "6": [restingHello("6", used)],
    },
  };
}

/**
 * #4211 and #4220 were done, got one more message and are done again, so a place came free for the fix of build 1223.4
 * (board CO-done-again).
 */
export function doneAgain(): BridgeData {
  const before = windowFull(true);
  const usage = { ...usedFiveHours(52), model: "claude-sonnet-5-5" };
  const said = before.said as Record<string, { messages: UIMessage[] }[]>;
  const answer = `Both committed what was left and are done again.

- [#4211 Date filter](session:9f2c41d7) is done. Tests ran after the last edit, 321 passed.
  ↑ 4 commits not pushed
- [#4220 Dependency upgrade](session:c81d07f2) is done. Tests ran after the last edit, 318 passed.
  ↑ 3 commits not pushed
- [Fix build 1223.4](session:5f0e9a64) started as a place came free.
- [#4215 Report export](session:3b60ae15) is checking what was left uncommitted.`;
  const askedAt = { startedAt: clockAt(14, 7), endedAt: clockAt(14, 9), end: "done" as const };
  return {
    ...before,
    limits: {
      ...{ sessions: 3, turns: 40, dollars: 30, spentUp: {}, share: 80, raisedAt: null },
      window: { used: 52, resetsAt: clockAt(15, 0) },
    },
    sessions: changed(before, {
      "3": { doneAgain: true, turns: 10, workLeft: { commits: 4, files: 0 } },
      "5": { doneAgain: true, turns: 6, workLeft: { commits: 3, files: 0 } },
    }),
    said: Object.fromEntries(
      Object.entries(said).map(([id, hellos]) => [
        id,
        hellos.map((hello) => ({
          ...{ ...hello, usage },
          messages:
            id === "2"
              ? [
                  ...hello.messages.slice(0, -2),
                  asked("commit", "Commit what #4211 and #4220 left. Also fix build 1223.4 on main.", askedAt),
                  { id: "commit-answer", role: "assistant", parts: [{ type: "text", content: answer }] },
                ]
              : hello.messages,
        })),
      ]),
    ),
  };
}

/** The coordinator told #4215 at 10:50 to build on #4211's branch, under your word, and #4215 asks now (board CO-session-asked). */
export function toldUnderWord(): BridgeData {
  const before = briefedSessions();
  const { sessions, said } = before;
  const question = "The PDF library is not in the project. Should I add it?";
  const looked = ["filters.ts", "list.tsx", "export.ts", "query.ts", "range.ts", "utc.ts", "toolbar.tsx", "menu.tsx"];
  const answer = (id: string, parts: UIMessage["parts"], content: string): UIMessage => ({
    ...{ id, role: "assistant" },
    parts: [...parts, { type: "text", content }],
  });
  const turn = (endedAt: number, minutes: number): TurnInfo => ({
    ...{ startedAt: endedAt - minutes * MINUTE, endedAt, end: "done" },
  });
  const edits = (files: readonly string[]) => files.flatMap((file) => edit(file, 1));
  const word: SaidBy = { who: "coordinator", label: "decided without you", word: "#4211 goes first if two collide" };
  const told = "Build on #4211's branch, lanes/4211-date-filter. You both change reports/list, and #4211 goes first.";
  const messages = [
    asked("4-brief", members[1]?.brief ?? "", turn(clockAt(8, 41), 125), BRIEF),
    answer(
      "4-placed",
      [...edits(["toolbar.tsx", "list.tsx", "export.ts"]), ...looked.slice(0, 3).flatMap(read)],
      "The export button goes in the list's toolbar.",
    ),
    asked("4-told", told, turn(clockAt(12, 40), 110), word),
    answer(
      "4-asks",
      [
        ...[...looked, "pages.ts", "rows.ts", "print.ts"].flatMap(read),
        ...edit("export.ts", 60, 6),
        ...edit("toolbar.tsx", 20, 4),
        ...edit("list.tsx", 12, 4),
        ...edits(["export.test.ts"]),
        ...edit("routes.ts", 27),
      ],
      `The export builds its rows now, but nothing writes the file. **${question}**`,
    ),
  ];
  const now: Record<string, Partial<SessionInfo>> = {
    "4": { turns: 4, asked: { question, at: clockAt(12, 40) } },
    "5": { turns: 5, done: true, checked: { tests: "passed", count: 318 } },
  };
  const [window, week] = usedFiveHours(52).rateLimits;
  // The window that began in the morning has started over since.
  const usage = { ...loginHello.usage, rateLimits: [{ ...window, resetsAt: clockAt(14, 0) / 1000 }, week] };
  const idle = { ...loginHello, usage, context: { cwd: WEB, forkOf: null, sessionId: null } };
  return {
    ...before,
    sessions: sessions.map((s) => ({ ...s, ...now[s.id] })),
    said: {
      ...said,
      "4": [{ ...idle, threadId: "4", messages }],
      "5": [{ ...idle, threadId: "5" }],
    },
  };
}

/** #4215 did what it was told, and asks what is yours to say with its report (board CO-session-asks). */
export function asksWithItsReport(): BridgeData {
  const before = toldUnderWord();
  const question = "Change the title of #318 to “Export the report list as PDF” and have it close #4215?";
  const answers = ["Yes, change both", "No, leave them"];
  const word: SaidBy = {
    ...{ who: "coordinator", label: "decided without you" },
    word: "set auto-merge to the other 4 PRs",
  };
  const endedAt = clockAt(12, 40);
  const report = {
    done: "Marked #318 ready and turned on squash auto-merge into main. GitHub says that it is on. It merges once the required check passes.",
    left: "It isn't merged yet. Its title is still the branch's name and its description doesn't close #4215. I changed neither, as nobody asked for it.",
    learned: "",
    asks: { question, answers },
  };
  const messages: UIMessage[] = [
    ...EARLIER.slice(0, 1).flatMap(earlier),
    asked(
      "4-merge",
      "Turn on auto-merge for your pull request.",
      { startedAt: endedAt - MINUTE, endedAt, end: "done" },
      word,
    ),
    {
      ...{ id: "4-merged", role: "assistant" },
      parts: [
        ...did("view", "Bash", { command: "gh pr view 318 --json state,isDraft,statusCheckRollup" }),
        ...did("ready", "Bash", { command: "gh pr ready 318" }),
        ...did("merge", "Bash", { command: "gh pr merge 318 --auto --squash" }),
        ...did("on", "Bash", { command: "gh pr view 318 --json autoMergeRequest" }),
        ...did("report", REPORT_TOOL, report),
        {
          type: "text",
          content:
            "Auto-merge is on for #318, and it merges once the required check passes. It was a draft, so I marked it ready first.\n\nI left two things as they were:\n\n- **The issue stays open:** the description doesn't say that it closes #4215.\n- **The title is the branch's name,** and it becomes the commit on main.",
        },
      ],
    },
  ];
  return {
    ...before,
    sessions: changed(before, { "4": { asked: { question, answers, at: endedAt } } }),
    said: { ...before.said, "4": [restingHello("4", 14, messages)] },
  };
}

/** The coordinator told two sessions something under your words, the last one at 11:05, and nothing needs you (board CO-needs-quiet). */
export function decidedQuietly(): BridgeData {
  const before = briefedSessions();
  return {
    ...before,
    sessions: changed(before, {
      "2": { decided: { count: 2, at: clockAt(11, 5) } },
      "5": { done: true, checked: { tests: "passed", count: 318 } },
    }),
    said: {
      ...before.said,
      "1": [{ ...loginHello, usage: usedFiveHours(44) }],
      ...Object.fromEntries(["3", "4", "5"].map((id) => [id, [restingHello(id, 44)]])),
      "2": [{ ...loginHello, ...coordinatorHello(44), messages: conversation([WAKES.ended]) }],
    },
  };
}

/** The same with what it decided in its conversation: in its newest turn, or in an older one, which is folded. */
export function decidedInTurn(turn: "newest" | "older"): BridgeData {
  const before = decidedQuietly();
  const own = "5e0a94b1";
  const messages = conversation(turn === "newest" ? MORNING.slice(0, 3) : MORNING);
  return {
    ...before,
    decided: { [own]: [...DECIDED] },
    sessions: changed(before, { "2": { link: own } }),
    said: { ...before.said, "2": [{ ...loginHello, ...coordinatorHello(44), messages }] },
  };
}

/** `count` lines that no other text has, for an edit whose size is known. */
const lines = (name: string, count: number) => Array.from({ length: count }, (_, i) => `${name} ${i}`).join("\n");

/** A call of Claude's that went well, and what it was answered. */
const did = (id: string, name: string, input: Record<string, unknown>, content = ""): UIMessage["parts"] => [
  { ...{ type: "tool-call", id, name, arguments: "", input }, state: "input-complete" },
  { type: "tool-result", toolCallId: id, content, state: "complete" },
];

/** An earlier turn of the export's session, from who started it to how it opened its answer. */
interface Earlier {
  words: string;
  by?: SaidBy;
  answer: string;
  steps: number;
  files: number;
  /** How long it took, and when it ended. */
  minutes: number;
  at: number;
}

/** The messages of an earlier turn, whose steps edit `files` files and read the rest. */
function earlier({ words, by, answer, steps, files, minutes, at }: Earlier): UIMessage[] {
  const id = `turn-${at}`;
  const calls = Array.from({ length: steps }, (_, i) =>
    did(`${id}-${i}`, i < files ? "Edit" : "Read", { file_path: `reports/export/${i}.ts` }),
  );
  return [
    asked(id, words, { startedAt: at - minutes * MINUTE, endedAt: at, end: "done" }, by),
    { id: `${id}-answer`, role: "assistant", parts: [...calls.flat(), { type: "text", content: answer }] },
  ];
}

/** The export's turns before its last, as far as the app has words for them. The board gives no day, so all are today's. */
const EARLIER: Earlier[] = [
  {
    ...{ words: members[1]?.brief ?? "", by: BRIEF, answer: "The export button goes in the list's toolbar." },
    ...{ steps: 6, files: 3, minutes: 125, at: clockAt(8, 41) },
  },
  {
    words: "Build on #4211's branch, lanes/4211-date-filter. You both change reports/list, and #4211 goes first.",
    by: { who: "coordinator", label: "decided without you" },
    answer: "The PDF library is not in the project. Should I add it?",
    ...{ steps: 8, files: 0, minutes: 110, at: clockAt(10, 50) },
  },
  {
    ...{ words: "Yes, add it. Pin the version.", answer: "The PDF library is added and pinned." },
    ...{ steps: 5, files: 5, minutes: 38, at: clockAt(12, 44) },
  },
  {
    words: "Rebase on lanes/4220-upgrade before you go on. #4220 goes first.",
    ...{ by: { who: "coordinator", label: "your answer", answered: clockAt(13, 22) }, answer: "" },
    ...{ steps: 8, files: 7, minutes: 1, at: clockAt(13, 22) },
  },
  {
    words: "You were started again.",
    by: {
      ...{ who: "moonvane", label: "note" },
      again: { at: clockAt(13, 47), left: "14 turns in · 3 files not committed", cut: true },
    },
    ...{ answer: "The three uncommitted files are safe and committed.", steps: 4, files: 0, minutes: 30 },
    at: clockAt(13, 47),
  },
];

/** What the export's last turn changed: the file, and how many lines it added and took out. */
const CHANGED: [file: string, added: number, removed: number][] = [
  ["package.json", 1, 0],
  ["lockfile.json", 24, 0],
  ["index.ts", 2, 1],
  ["strings.ts", 6, 0],
  ["export.ts", 58, 4],
  ["pdf.ts", 63, 0],
  ["toolbar.tsx", 12, 5],
  ["list.tsx", 9, 10],
  ["export.test.ts", 37, 0],
];

/** What #4215 says when it is done, as board CO-session-done shows it. */
const REPORTED = {
  report: {
    done: "The PDF export and its tests. 326 tests pass.",
    left: "",
    learned: "The PDF library's version is pinned in the manifest.",
  },
  answer: "The report list has a PDF export, built on #4211.",
};

/** #4215 is done, with something left and more to tell (board CO-session-report). */
export const sessionReportsAtLength = (): BridgeData =>
  sessionReports({
    report: {
      done: "The report list exports to PDF from its toolbar, with the filters that are on. A long customer name ran out of its column at 960px, so I made the page landscape and checked it again with a second screenshot (commit `4be19c2`, not pushed). The export reads the filter from #4211's branch instead of its own copy. All 326 tests pass.",
      left: "The branch sits on 4 commits of #4211 that aren't merged. Merge #4211 first, or cherry-pick `4be19c2` and `91d0f3a` onto main.",
      learned: "The PDF library's version is pinned in the manifest, so an upgrade of the others doesn't move it.",
    },
    answer: `${REPORTED.answer}\n\nThe button stands beside Filter in the toolbar. It exports what the list shows, with the filters that are on, and says how many reports went in.`,
  });

/** #4215 is done: it reported to its coordinator at the end of its last answer (board CO-session-done). */
export function sessionReports({ report, answer } = REPORTED): BridgeData {
  const before = briefedSessions();
  const endedAt = clockAt(9, 9);
  const passed = [321, 326, 318, 326];
  const startedAt = clockAt(8, 41);
  const build = {
    ...{ id: "6", title: "Fix build 1223.4", cwd: WEB, state: "running" as const, startedAt, begunAt: startedAt },
    ...{ startedBy: "2", turns: 2, branch: { name: "lanes/build-1223.4", pushed: true } },
  };
  const its = [...before.sessions.filter((s) => s.startedBy === "2"), build].map((s, i) => ({
    ...{ ...s, done: true as const, branch: { name: s.branch?.name ?? "", pushed: true } },
    checked: { tests: "passed" as const, count: passed[i] ?? 0 },
  }));
  const last: UIMessage[] = [
    asked(
      "restart",
      "Go on with what you were doing when MoonVane quit.",
      { startedAt: endedAt - 64 * MINUTE, endedAt, end: "done" },
      { who: "coordinator", label: "decided without you", word: "Go on after a restart", rule: true },
    ),
    {
      ...{ id: "restart-answer", role: "assistant" },
      parts: [
        ...CHANGED.flatMap(([file, added, removed]) =>
          did(file, "Edit", {
            ...{ file_path: `reports/export/${file}`, new_string: lines("new", added) },
            old_string: removed > 0 ? lines("old", removed) : "",
          }),
        ),
        ...did("test-export", "Bash", { command: "npm test -- export" }, " Tests  9 passed (9)"),
        ...did("test", "Bash", { command: "npm test" }, " Tests  326 passed (326)"),
        ...did("report", REPORT_TOOL, report),
        ...did("done", "mcp__kladler-phase__work_done", {}),
        { type: "text", content: answer },
      ],
    },
  ];
  const used = usedFiveHours(11);
  const [five, week] = used.rateLimits;
  // The window is newer than the other boards' one, which is over by then.
  const usage = {
    ...used,
    rateLimits: [
      { ...five, resetsAt: clockAt(18, 0) / 1000 },
      { ...week, utilization: 38 },
    ],
  };
  const context = { cwd: WEB, forkOf: null, sessionId: null };
  return {
    ...before,
    sessions: [...before.sessions.filter((s) => s.id === "2"), ...its, login],
    workspaces: [
      { id: "w1", root: { kind: "pane", id: "p1", tabs: ["2", "3", "4", "5", "6"], active: "4" }, focus: "4" },
      { id: "w2", root: { kind: "pane", id: "p2", tabs: ["1"], active: "1" }, focus: "1" },
    ],
    said: {
      ...before.said,
      ...Object.fromEntries(its.map(({ id }) => [id, [{ ...loginHello, threadId: id, context, usage }]])),
      "4": [{ ...loginHello, threadId: "4", context, usage, messages: [...EARLIER.flatMap(earlier), ...last] }],
    },
  };
}

const DECIDED: readonly Decided[] = [
  {
    ...{ id: "branch", at: clockAt(10, 50), session: "3b60ae15", word: "#4211 goes first if two collide" },
    summary: "Told #4215 to build on #4211's branch. The two would have conflicted in reports/list.",
  },
  {
    ...{ id: "lockfile", at: clockAt(11, 5), session: "c81d07f2", word: "a new lockfile is fine" },
    summary: "Answered #4220: “Yes, make a new lockfile.”",
  },
];

/** The coordinator wrote to #4215 and #4220 without asking you (board CO-decided). #4215 starts to work once the page has it say so. */
export function decidedAlone(decided: readonly Decided[] = DECIDED): BridgeData {
  const before = briefedSessions();
  const own = "5e0a94b1";
  const done: Wake = {
    ...after(
      ANSWERED,
      wakeAt(
        clockAt(11, 48),
        "#4220",
        " reported that it is done",
        `One is ready for you to review and two are working. Nothing waits for you.

- [#4220 Dependency upgrade](session:c81d07f2) is done. Tests ran after the last edit, 318 passed.
  ↑ 2 commits not pushed
- [#4211 Date filter](session:9f2c41d7) is writing tests. You answered its question at 09:34.
- [#4215 Report export](session:3b60ae15) builds on #4211's branch.`,
      ),
    ),
    decided: decided.map((d) => d.id),
  };
  return {
    ...before,
    decided: { [own]: [...decided] },
    sessions: changed(before, {
      "2": { link: own, tokens: 38_000, wakes: 12 },
      "3": { task: "Writing tests", turns: 6, sinceLooked: { added: 84, removed: 31, turns: 3, at: now } },
      "4": {
        ...{ task: "Rebuilding the export on #4211's branch", turns: 4 },
        sinceLooked: { added: 120, removed: 14, turns: 1, at: now },
      },
      "5": upgradeDone,
    }),
    said: {
      ...before.said,
      "2": [{ ...loginHello, ...coordinatorHello(44), messages: conversation([...MORNING.slice(0, 2), done]) }],
      "4": [restingHello("4", 44)],
      "5": [restingHello("5", 44)],
    },
  };
}

/** What the coordinator may decide after that: under a word from your first message, the other taken back, and two rules. */
function mayDecide(): Rules {
  const saidAt = clockAt(8, 40);
  return {
    words: [
      { ...{ id: "w1", quote: "#4211 goes first if two collide", saidAt }, used: 1, takenBack: false },
      { ...{ id: "w2", quote: "A new lockfile is fine", saidAt }, used: 1, takenBack: true },
    ],
    standing: ["Go on after a restart", "Fix a failed build on my branches"].map((text) => ({
      ...{ id: text, folder: WEB, text },
      usedAt: [],
    })),
  };
}

/** Its Rules then (board CO-rules). */
export const itsRules = (): BridgeData => ({ ...takenBack(), rules: { "2": mayDecide() } });

/** #4215 ended its turn at 12:40 with a question no word covers, and the coordinator left it to you (boards CO-passes-on, CO-rule-draft and CO-needs-asked). */
export function passesOn(): BridgeData {
  const before = briefedSessions();
  const question = "The PDF library is not in the project. Should I add it?";
  const why = "nothing you said covers a new dependency";
  const at = clockAt(12, 40);
  const wake = wakeAt(
    at,
    "#4215",
    " ended a turn with a question",
    `#4215 asks something I may not answer.

- [#4215 Report export](session:3b60ae15) ended its turn with: “${question}”
  A question in its chat · since 12:40 · ${why}`,
  );
  return {
    ...before,
    rules: { "2": mayDecide() },
    sessions: changed(before, {
      "2": { tokens: 44_000, wakes: 14, decided: { count: 2, at: clockAt(11, 5) } },
      "3": { task: "Writing tests", turns: 6, sinceLooked: { added: 84, removed: 31, turns: 3, at: now } },
      "4": {
        ...{ turns: 8, sinceLooked: { added: 120, removed: 14, turns: 4, at: now } },
        asked: { question, at, passedOn: { question, why, rule: "Add a dependency a session asks for" } },
      },
      "5": upgradeDone,
    }),
    said: {
      ...before.said,
      "1": [{ ...loginHello, usage: usedFiveHours(52) }],
      "2": [{ ...loginHello, ...coordinatorHello(52), messages: conversation([...MORNING.slice(0, 3), wake]) }],
      "4": [restingHello("4", 52)],
      "5": [restingHello("5", 52)],
    },
  };
}

/** The same question, given with its report as one #4215 can't go on without, just asked (board CO-needs-stuck). */
export function stuckOnYou(): BridgeData {
  const before = passesOn();
  const question = "The PDF library is not in the project. Should I add it?";
  const asked = {
    question,
    at: clockAt(12, 40),
    answers: ["Yes, add it", "No, find another way"],
    stuck: true as const,
  };
  return { ...before, sessions: changed(before, { "4": { asked } }) };
}

/** What two of its sessions learned (board CO-notes). */
export function itsNotes(): BridgeData {
  const lockfile = {
    ...{ id: "lockfile", from: "#4220 Dependency upgrade", at: clockAt(11, 5) },
    text: "The install fails on the old lockfile after the upgrade. Make a new one.",
  };
  const minutes = {
    ...{ id: "minutes", from: "#4211 Date filter", at: clockAt(9, 50) },
    text: "The full test run takes 4 minutes. Run the reports tests alone while you work.",
  };
  const subjects = [
    { name: "Build and install", notes: [lockfile] },
    { name: "Reports", notes: [minutes] },
  ];
  return { ...decidedAlone(), notes: { "2": [{ folder: WEB, subjects, unread: [] }] } };
}

/** You took back what #4220 was told, after it had made a commit on it (boards CO-taken-back and CO-session-taken-back). */
export function takenBack(): BridgeData {
  const at = clockAt(12, 12);
  const since = { turns: 1, commits: 1, subject: "New lockfile", files: 0 };
  const before = decidedAlone(
    DECIDED.map((d) => (d.id === "lockfile" ? { ...d, back: { at, told: "told", since } } : d)),
  );
  const messages = [
    ...earlier({
      ...{ words: members[2]?.brief ?? "", by: BRIEF, steps: 12, files: 0, minutes: 142, at: clockAt(8, 41) },
      answer: "The install failed on the old lockfile. Should I make a new one?",
    }),
    ...earlier({
      ...{ words: "Yes, make a new lockfile.", by: { who: "coordinator", label: "decided without you" } },
      ...{ answer: "The dependencies are upgraded, with a new lockfile.", steps: 5, files: 2, minutes: 43 },
      at: clockAt(11, 5),
    }),
    ...earlier({
      words:
        "The message “Yes, make a new lockfile” no longer stands. Do nothing more on it, and wait for a word from the person you work for.",
      by: { who: "moonvane", label: "taken back", takenBack: at },
      answer:
        "Understood. I had already committed “New lockfile” before this reached me. I've left it as it is and I'm doing nothing more.",
      ...{ steps: 0, files: 0, minutes: 1, at },
    }),
  ];
  return { ...before, said: { ...before.said, "5": [restingHello("5", 44, messages)] } };
}

/** You had marked #4220 done, and asked for one more thing of it, so it is open again (board CO-opened-again). */
export function openedAgain(): BridgeData {
  const at = clockAt(12, 20);
  const before = decidedAlone();
  const opened: Decided = {
    ...{ id: "conflict", at, session: "c81d07f2", word: "Have #4220 fix the conflict with main", opened: true },
    summary: "Told #4220 to merge main and resolve the conflict in the lockfile.",
  };
  const answer = `#4220 is open again and fixes the conflict.

- [#4220 Dependency upgrade](session:c81d07f2) is resolving the conflict with main.
  You had marked it done · open again since 12:20
- [#4211 Date filter](session:9f2c41d7) is writing tests.
- [#4215 Report export](session:3b60ae15) builds on #4211's branch.`;
  return {
    ...before,
    decided: { "5e0a94b1": [opened] },
    sessions: before.sessions.map((s) => {
      const { done: _done, checked: _checked, ...open } = s;
      return s.id === "5" ? { ...open, task: "Merging main", turns: 6 } : s;
    }),
    said: {
      ...before.said,
      "2": [
        {
          ...{ ...loginHello, ...coordinatorHello(44) },
          messages: [
            ...conversation(MORNING.slice(0, 2)),
            asked("conflict", "Have #4220 fix the conflict with main.", { startedAt: at, endedAt: at, end: "done" }),
            {
              ...{ id: "conflict-answer", role: "assistant" },
              parts: [
                ...did(
                  ...(["tell", "mcp__moonvane-coordinator__message_session"] as const),
                  {},
                  JSON.stringify({ decision: "conflict", at }),
                ),
                { type: "text", content: answer },
              ],
            },
          ],
        },
      ],
    },
  };
}

/** You want to take back what #4215 was told while it works on that, with two commits so far (board CO-taking-back). */
export function takingBack(): BridgeData {
  const before = decidedAlone();
  // When the page has #4215 start to work.
  const since = clockAt(12, 12);
  return {
    ...before,
    sessions: changed(before, { "4": { activeAt: since } }),
    atWork: { since, first: true, commits: 2 },
  };
}

/** What each of the coordinator's sessions did once all are done, in the order they started. */
const FINISHED: Record<string, Partial<SessionInfo>> = {
  "3": finished(321, [96, 31], 3, 9),
  "4": finished(326, [212, 20], 5, 24),
  "5": finished(318, [12, 9], 2, 5),
  "6": finished(326, [9, 2], 1, 7),
};

function finished(count: number, [added, removed]: [number, number], commits: number, turns: number) {
  return {
    ...{ done: true as const, checked: { tests: "passed" as const, count }, workLeft: { commits, files: 0 }, turns },
    ...{ begunAt: clockAt(8, 41) - DAY, sinceLooked: { added, removed, turns, at: now } },
  };
}

/** The end of the conversation: what it told you the day before, a fourth session, and the wake at 09:10 that found all done. */
function untilAllDone(): UIMessage[] {
  const yesterday = (hours: number, minutes: number) => clockAt(hours, minutes) - DAY;
  const at = clockAt(8, 5);
  const opened: Wake = {
    ...{ at, headline: "MoonVane opened", closedAt: yesterday(17, 40), more: 0, decided: ["go-on"] },
    // The board draws no wake for the session that started once you raised the share, so this one tells it.
    text: `${buildLeft(yesterday(14, 11))}
08:05 MoonVane opened. The person had quit it yesterday, so it was closed for 14 hours.`,
    answer: "Two sessions were cut mid-turn, and I sent both on.",
  };
  const last = wakeAt(
    clockAt(9, 10),
    "#4215",
    " reported that it is done",
    `All four are done and checked.

- [#4220 Dependency upgrade](session:c81d07f2). Tests ran after the last edit, 318 passed.
- [#4211 Date filter](session:9f2c41d7) includes the end date. Tests ran after the last edit, 321 passed.
- [#4215 Report export](session:3b60ae15) adds the PDF export, built on #4211. Tests ran after the last edit, 326 passed.
- [Fix build 1223.4](session:e41b7a60). Tests ran after the last edit, 326 passed.`,
  );
  const stopped = itStopped(yesterday(13, 45), "#4215 stopped with an error.");
  return [
    ...conversation([stopped]),
    ...buildStarted(yesterday(14, 8)),
    ...conversation([after(ranAgain(stopped.at), opened), last]).slice(2),
  ];
}

/** You asked for a fix of build 1223.4, which was answered at `at` and waited for the 5-hour window. */
const buildStarted = (at: number): UIMessage[] => [
  asked("build", "Also fix build 1223.4 on main.", { startedAt: at - MINUTE, endedAt: at, end: "done" }),
  {
    ...{ id: "build-answer", role: "assistant" },
    parts: [
      { type: "text", content: "Fix build 1223.4 started when you raised the limit." },
      ...did(
        ...(["start-build", "mcp__moonvane-coordinator__start_sessions"] as const),
        { sessions: [{ name: "Fix build 1223.4", folder: WEB }] },
        JSON.stringify({
          startedAt: at,
          sessions: [
            { name: "Fix build 1223.4", id: "e41b7a60", queued: "It starts once the 5-hour window resets at 15:00." },
          ],
        }),
      ),
    ],
  },
];

/** What a wake says of that session, which left the queue at `at`. */
const buildLeft = (at: number) =>
  `${new Date(at).toLocaleDateString("sv-SE")} ${new Date(at).toTimeString().slice(0, 5)} [Fix build 1223.4](session:e41b7a60) ${LEFT_QUEUE}.`;

/** The same with where each session is on its way out, as main says it of its row. */
export function withWaysOut(data: BridgeData): BridgeData {
  const [landing] = data.landing?.["2"] ?? [];
  const outOf = (id: string) => {
    const row = landing?.rows.find((r) => r.session === id);
    return landing && row && wayOutOf(row, landing);
  };
  return {
    ...data,
    sessions: data.sessions.map(({ wayOut: _, ...s }) => {
      const wayOut = outOf(s.id);
      return wayOut ? { ...s, wayOut } : s;
    }),
  };
}

/** All four sessions are done, with nothing pushed, and the order they land in (boards CO-done and CO-landing). */
export function allFourDone(): BridgeData {
  const before = briefedSessions();
  const [first] = before.sessions;
  const startedAt = clockAt(14, 11) - DAY;
  const build: SessionInfo = {
    ...{ id: "6", title: "Fix build 1223.4", cwd: WEB, state: "running", startedAt, startedBy: "2", link: "e41b7a60" },
    branch: { name: "lanes/build-1223.4", pushed: false },
  };
  const all = [...before.sessions.filter((s) => s.startedBy === "2"), build];
  const own = "5e0a94b1";
  const used = usedFiveHours(11);
  const [five, week] = used.rateLimits;
  const usage = { ...used, rateLimits: [five, { ...week, utilization: 38 }] };
  const context = { cwd: WEB, forkOf: null, sessionId: null };
  const row = (session: string, branch: string, why: Why): LandingRow => ({
    ...{ session, branch, tip: `${session}0ff1ce`, why },
  });
  return withWaysOut({
    ...before,
    decided: {
      [own]: [
        {
          ...{ id: "go-on", at: clockAt(8, 5), session: "3b60ae15", word: "Go on after a restart" },
          summary: "Told #4215 to go on with what it was doing.",
        },
      ],
    },
    landing: {
      "2": [
        {
          folder: WEB,
          ...{
            onto: "main",
            to: "https://dev.azure.com/shop/shop/_git/shop-web",
            host: "azure",
            pulls: true,
            yours: false,
          },
          rows: [
            row("5", "lanes/4220-upgrades", { is: "clean", after: [] }),
            row("3", "lanes/4211-date-filter", { is: "clean", after: ["5"] }),
            { ...row("4", "lanes/4215-report-export", { is: "built-on", on: ["3"] }), holds: ["3"] },
            row("6", "lanes/build-1223.4", { is: "anywhere", only: "ci" }),
          ],
        },
      ],
    },
    sessions: [
      ...(first ? [{ ...first, link: own, tokens: 71_000, wakes: 26 }] : []),
      ...all.map((s) => ({ ...s, ...FINISHED[s.id] })),
      login,
    ],
    workspaces: [
      { id: "w1", root: { kind: "pane", id: "p1", tabs: ["2", "3", "4", "5", "6"], active: "2" }, focus: "2" },
      { id: "w2", root: { kind: "pane", id: "p2", tabs: ["1"], active: "1" }, focus: "1" },
    ],
    said: {
      ...{ "1": [{ ...loginHello, usage }] },
      ...Object.fromEntries(all.map(({ id }) => [id, [{ ...loginHello, threadId: id, context, usage }]])),
      "2": [
        {
          ...{ ...loginHello, ...coordinatorHello(11), messages: untilAllDone() },
          usage: { ...usage, model: "claude-sonnet-5-5" },
        },
      ],
    },
  });
}

/** The same with work left in two of them that isn't committed (board CO-uncommitted). */
export function twoUncommitted(): BridgeData {
  const done = allFourDone();
  const files: Record<string, number> = { "3": 3, "4": 7 };
  return {
    ...done,
    sessions: done.sessions.map((s) =>
      files[s.id] && s.workLeft ? { ...s, workLeft: { ...s.workLeft, files: files[s.id] ?? 0 } } : s,
    ),
  };
}

/** The same with the second left out, on which the third is built (board CO-left-out). */
export function oneLeftOut(): BridgeData {
  const done = allFourDone();
  const order = done.landing?.["2"]?.[0];
  if (!order) throw new Error("The four have no order");
  const rows = order.rows.map((row): LandingRow => (row.session === "3" ? { ...row, leftOut: true } : row));
  return withWaysOut({ ...done, landing: { "2": [{ ...order, rows }] } });
}

/** The draft that was opened `i`th of the four, as Landing has it. */
export const draftOf = (i: number, host: "github" | "azure" = "azure"): NonNullable<LandingRow["pull"]> => ({
  key:
    host === "github"
      ? { organization: "shop", repositoryId: "501", id: 518 + i }
      : { organization: "shop", repositoryId: "7c1e0d52", id: 1842 + i },
  ...{ open: true, draft: true, at: clockAt(9, 14) + i },
});

/** The same on GitHub, with what became of each branch once you pressed the button at 09:14. */
function onGitHub(became: (i: number) => Partial<LandingRow>): BridgeData {
  const done = allFourDone();
  const order = done.landing?.["2"]?.[0];
  if (!order) throw new Error("The four have no order");
  return withWaysOut({
    ...done,
    worksIn: [{ branch: "main", remote: "GitHub" }],
    landing: {
      "2": [
        {
          ...{ ...order, to: "https://github.com/shop/shop-web.git", host: "github" },
          rows: order.rows.map((row, i) => ({ ...row, pushed: { at: clockAt(9, 14) + i }, ...became(i) })),
        },
      ],
    },
    sessions: done.sessions.map((s) =>
      s.startedBy === "2" && s.branch
        ? { ...s, branch: { ...s.branch, pushed: true }, workLeft: { commits: 0, files: 0 } }
        : s,
    ),
  });
}

/** The four are pushed, and none has a pull request (board CO-pushed). */
export const allFourPushed = () => onGitHub(() => ({}));

/** GitHub didn't answer for the third, so two drafts are open (board CO-landing-failed). */
export const twoOpened = () =>
  onGitHub((i) => ({
    ...(i < 2 && { pull: draftOf(i, "github") }),
    ...(i === 2 && { failed: "GitHub didn't answer within 30 seconds." }),
  }));

/** The same once you pressed Push and open 4 drafts at 09:14 (board CO-landed). */
export function allFourLanded(): BridgeData {
  const done = allFourDone();
  const order = done.landing?.["2"]?.[0];
  if (!order) throw new Error("The four have no order");
  const landed = (row: LandingRow, i: number): LandingRow => ({
    ...row,
    pushed: { at: clockAt(9, 14) + i },
    pull: draftOf(i),
  });
  const isPushed = (s: SessionInfo): SessionInfo => ({
    ...s,
    ...(s.branch && { branch: { ...s.branch, pushed: true } }),
    workLeft: { commits: 0, files: 0 },
  });
  return withWaysOut({
    ...done,
    landing: { "2": [{ ...order, rows: order.rows.map(landed) }] },
    sessions: done.sessions.map((s) => (s.startedBy === "2" ? isPushed(s) : s)),
  });
}

/** When MoonVane opens on board CO-back: the day after all that the boards before it show. */
export const REOPENED_AT = clockAt(8, 5) + DAY;

/** MoonVane opened again after a night, and the coordinator sent on the two sessions that were cut off (board CO-back). */
export function backAfterQuit(): BridgeData {
  const before = windowFull(true);
  const own = "5e0a94b1";
  const goOn = (id: string, session: string, summary: string): Decided => ({
    ...{ id, at: REOPENED_AT, session, word: "Go on after a restart", rule: true, summary },
  });
  const opened: Wake = {
    ...{ at: REOPENED_AT, headline: "MoonVane opened", closedAt: clockAt(17, 40), more: 0 },
    decided: ["a1c5e2f0", "b7d03e94"],
    text: `${buildLeft(clockAt(14, 11))}
08:05 MoonVane opened. The person had quit it at ${new Date(clockAt(17, 40)).toLocaleDateString("sv-SE")} 17:40, so it was closed for 14 hours.
08:05 [#4215 Report export](session:3b60ae15) was cut off in the middle of a turn when MoonVane closed, and has done nothing since. The last tool it called there is Edit.
08:05 [Fix build 1223.4](session:e41b7a60) was cut off in the middle of a turn when MoonVane closed, and has done nothing since. The last tool it called there is Bash.`,
    answer: `MoonVane was closed for 14 hours. Two sessions were cut mid-turn, and I sent both on.

- [#4215 Report export](session:3b60ae15) was cut in the middle of an edit. It is checking the file first.
- [Fix build 1223.4](session:e41b7a60) was cut while it ran the tests. It is running them again.`,
  };
  const stopped = itStopped(clockAt(13, 45), "#4215 stopped with an error.");
  const used = usedFiveHours(6);
  const [five, week] = used.rateLimits;
  const usage = {
    ...used,
    rateLimits: [
      { ...five, resetsAt: (REOPENED_AT + 4 * 3_600_000) / 1000 },
      { ...week, utilization: 38 },
    ],
  };
  const hello = (id: string) => ({ ...restingHello(id, 6), usage });
  return {
    ...before,
    limits: {
      ...{ sessions: 3, turns: 40, dollars: 30, spentUp: {}, share: 80, raisedAt: null },
      window: { used: 6, resetsAt: REOPENED_AT + 4 * 3_600_000 },
    },
    decided: {
      [own]: [
        goOn("a1c5e2f0", "3b60ae15", "Told #4215 to go on with what it was doing when MoonVane quit."),
        goOn("b7d03e94", "e41b7a60", "Told Fix build 1223.4 to go on with what it was doing when MoonVane quit."),
      ],
    },
    sessions: changed(before, {
      "2": { link: own, tokens: 66_000, wakes: 22 },
      "4": {
        ...{ task: "Checking the file it was editing", turns: 21 },
        sinceLooked: { added: 201, removed: 20, turns: 1, at: now },
      },
      "6": {
        ...{ link: "e41b7a60", task: "Running the tests again", turns: 6 },
        ...{ branch: { name: "lanes/build-1223.4", pushed: false } },
        sinceLooked: { added: 9, removed: 2, turns: 1, at: now },
      },
    }),
    said: {
      "1": [{ ...loginHello, usage }],
      "2": [
        {
          ...{ ...loginHello, ...coordinatorHello(6), usage: { ...usage, model: "claude-sonnet-5-5" } },
          messages: [
            ...withConflict(stopped),
            ...buildStarted(clockAt(14, 8)),
            ...conversation([after(ranAgain(stopped.at), opened)]).slice(2),
          ],
        },
      ],
      ...{ "3": [hello("3")], "4": [{ ...hello("4"), busy: true }] },
      ...{ "5": [hello("5")], "6": [{ ...hello("6"), busy: true }] },
    },
  };
}
