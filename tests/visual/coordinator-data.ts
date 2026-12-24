import {
  type ProposalCard,
  type QuestionCard,
  SAID_FLAG,
  type SaidBy,
  TURN_FLAG,
  type TurnInfo,
} from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import type { BridgeData } from "./bridge.js";

// What the CO boards draw: shop-web, whose items #4211, #4215 and #4220 a coordinator takes on.

const DAY = 24 * 3_600_000;
const MINUTE = 60_000;

/** A time of the boards' made-up day, today. */
export const clockAt = (hours: number, minutes: number): number => new Date().setHours(hours, minutes, 0, 0);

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

/** What shop-web's folder says to the strip over its coordinator. */
const worksIn = { branch: "main", remote: "Azure DevOps" };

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
function conversation(wakes: readonly (typeof WAKES)["card"][]): UIMessage[] {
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
    ...wakes.flatMap(({ text, answer, ...wake }): UIMessage[] => {
      const id = `wake-${wake.at}`;
      const turn = { startedAt: wake.at, endedAt: wake.at + MINUTE / 3, end: "done" as const };
      return [
        asked(id, text, turn, { who: "moonvane", label: "wake", wake }),
        { id: `${id}-answer`, role: "assistant", parts: [{ type: "text", content: answer }] },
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

const proposal: ProposalCard = {
  ...{ id: "proposal", kind: "proposal", folder: WEB, mode: null, model: null },
  sessions: [
    {
      ...{ name: "#4211 Date filter", brief: "Fix the date filter on the report list, with a test." },
      ...{ owns: "reports/filters", branch: "lanes/4211-date-filter" },
    },
    {
      ...{ name: "#4215 Report export", brief: "Add a PDF export to the report list." },
      ...{ owns: "reports/export · may read reports/list", branch: "lanes/4215-report-export" },
    },
    {
      ...{ name: "#4220 Dependency upgrade", brief: "Upgrade the dependencies the work item names. Tests must pass." },
      ...{ owns: "the manifest and the lockfile", branch: "lanes/4220-upgrades" },
    },
  ],
};

/** The coordinator proposes its first three sessions, which wait for Start (board CO-proposes). */
export function proposesSessions(): BridgeData {
  const startedAt = clockAt(8, 38);
  const goal: UIMessage = {
    ...{ id: "goal", role: "user", parts: [{ type: "text", content: COORDINATE_GOAL }] },
    metadata: { [TURN_FLAG]: { startedAt } },
  };
  const answer: UIMessage = {
    ...{ id: "answer", role: "assistant" },
    parts: [
      { type: "text", content: "Three sessions, each in a worktree of its own. Nothing has started." },
      {
        ...{ type: "tool-call", id: "start", name: "mcp__moonvane-coordinator__start_sessions", arguments: "" },
        ...{ input: { sessions: proposal.sessions.map((s) => ({ ...s, folder: WEB })) }, state: "input-complete" },
      },
    ],
  };
  const context = { cwd: WEB, forkOf: null, sessionId: null };
  return {
    ...beforeCoordinator,
    sessions: [
      {
        ...{ id: "2", title: "Coordinator · shop-web", cwd: WEB, state: "running", startedAt },
        coordinator: { mode: null, model: null },
        tokens: 3000,
      },
      login,
    ],
    worksIn,
    waiting: [{ sessionId: "2", card: proposal, since: clockAt(8, 39) }],
    said: {
      "1": [loginHello],
      "2": [
        {
          ...{ ...loginHello, ...coordinating(), threadId: "2", busy: true, context },
          ...{ messages: [goal, answer], cards: [proposal] },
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

type Wake = (typeof WAKES)["card"];

/** A wake by one fact about a session, by its number, and what the coordinator answered. */
function wakeAt(at: number, number: string, what: string, answer: string): Wake {
  const member = members.find((m) => m.title.startsWith(number));
  const link = `[${member?.title}](session:${member?.link})`;
  return { at, headline: `${number}${what}`, more: 0, text: `${clock(at)} ${link}${what}.`, answer };
}

const clock = (at: number) => new Date(at).toLocaleTimeString("sv-SE", { timeStyle: "short" });

/** The day's wakes until noon, as the boards of a coordinator that stopped fold them. */
const MORNING: readonly Wake[] = [
  { ...WAKES.ended, answer: "Three sessions were working. Nothing needed you." },
  { ...WAKES.card, answer: "#4211 waited for your answer." },
  wakeAt(
    clockAt(11, 48),
    "#4220",
    " reported that it is done",
    "One was ready for you to review and two were working.",
  ),
  wakeAt(clockAt(12, 40), "#4215", " ended a turn with a question", "#4215 asked something I may not answer."),
];

const OVERLOADED = "API Error: 529 overloaded_error";
const TOOK_UP = wakeAt(clockAt(13, 2), "#4215", " took up your reply", OVERLOADED);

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
      ...{ who: "coordinator", label: "your answer at 13:22" },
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

/** #4215's process ended at 13:45, which woke the coordinator (boards CO-session-stopped and CO-session-ended). */
export function sessionStopped(): BridgeData {
  const before = briefedSessions();
  const stopped = wakeAt(
    clockAt(13, 45),
    "#4215",
    "'s process ended",
    `#4215 stopped with an error. The other two are done.

- [#4215 Report export](session:3b60ae15) stopped: the session's process ended.
  14 turns in · its work is in lanes/4215-report-export · 3 files not committed
- [#4211 Date filter](session:9f2c41d7) is done. Tests ran after the last edit, 321 passed.
  ↑ 3 commits not pushed`,
  );
  const conflict: Wake = {
    ...{ at: clockAt(13, 20), headline: "the merge forecast found a conflict", more: 0 },
    ...{ text: "13:20 #4215 and #4220 would conflict in package.json.", answer: "#4215 and #4220 would conflict." },
  };
  const again = { at: clockAt(13, 6), error: OVERLOADED, tries: 3 };
  const later = conversation([conflict, stopped]).slice(2);
  return {
    ...before,
    sessions: changed(before, {
      "2": { tokens: 57_000, wakes: 19 },
      "3": {
        ...{ done: true, checked: { tests: "passed", count: 321 }, workLeft: { commits: 3, files: 0 }, turns: 9 },
        sinceLooked: { added: 96, removed: 31, turns: 6, at: now },
      },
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
          messages: [
            ...untilItStopped(),
            ...later.map((m, i) =>
              i === 0
                ? {
                    ...m,
                    metadata: {
                      ...m.metadata,
                      [SAID_FLAG]: { who: "moonvane", label: "wake", wake: wakeOf(conflict), again },
                    },
                  }
                : m,
            ),
          ],
        },
      ],
      "3": [restingHello("3", 71)],
      "4": [{ ...restingHello("4", 71, untilItEnded()), stopped: true }],
      "5": [restingHello("5", 71)],
    },
  };
}

const wakeOf = ({ at, headline, more }: Wake) => ({ at, headline, more });
