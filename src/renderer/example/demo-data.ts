// The made-up shop that `npm run demo` (demo.ts) plays: its sessions, cards, diffs, pull requests and sprint.

import type { InboxPull, SprintFound, WorkItemDetails, WorkItemRow } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import type { SessionInfo } from "../../main/sessions/sessions.ts";
import type { Waiting } from "../../shared/cards.ts";
import { SURFACE_EVENTS } from "../session/surface-store.ts";
import type { BridgeData } from "./bridge.ts";
import { contextOf } from "./context-data.ts";
import { pullList } from "./pull-list-data.ts";

export const FOLDER = "/Users/me/Projects/shop-web";
export const TASK = "Add a dark mode switch to Settings";
/** The pull request the demo opens. */
export const PULL = "Checkout: retry failed card payments";

const now = Date.now();
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

/** The session the demo starts, as main lists it: with a link, which its Review needs. */
export const started: SessionInfo = {
  id: "4",
  link: "link-4",
  cwd: FOLDER,
  title: "Dark mode switch in Settings",
  state: "running",
  startedAt: now,
};
/** The sessions already at work when the demo opens. */
const sessions: SessionInfo[] = [
  { id: "1", title: "Refund emails", cwd: FOLDER },
  { id: "2", title: "Retry failed webhooks", cwd: "/Users/me/Projects/shop-api" },
  { id: "3", title: "Docs screenshots", cwd: "/Users/me/Projects/docs-site" },
].map((s, i) => ({ ...s, link: `link-${s.id}`, state: "running", startedAt: now - (i + 1) * 9 * MIN }));

/** What a session says as the window connects to it. */
export const hello = (cwd: string, task: string, tokens: number, busy = true) => ({
  type: "hello",
  context: { cwd, forkOf: null, sessionId: null },
  auth: "subscription",
  threadId: task,
  messages: [{ id: "u1", role: "user", parts: [{ type: "text", content: task }] }],
  cards: [],
  openScreens: [],
  busy,
  handover: null,
  stopped: false,
  settings: {
    model: null,
    effort: "high",
    mode: "default",
    models: [{ value: "default", displayName: "Opus 5.5", description: "", resolvedModel: null, efforts: ["high"] }],
  },
  usage: {
    model: "claude-opus-5-5",
    context: contextOf(tokens),
    costUsd: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    turns: 1,
    lastTurnMs: null,
    rateLimits: [
      { window: "five_hour", utilization: 34, resetsAt: now + 130 * MIN, status: "allowed" },
      { window: "seven_day", utilization: 21, resetsAt: now + 4 * DAY, status: "allowed" },
    ],
  },
});

/** What Claude wrote to ask where the switch goes. */
export const SWITCH = `surface "switch" title="Where the switch goes" slot=stage wait=true {
  recommend "appearance" confidence=medium why="It sits with the other theme choices." cost="One more click than the title bar"
  options layout=columns {
    option "appearance" title="In Appearance" recommended=true pros=["Found where people look for it"] cons=["Only in Settings"] {
      frame kit=kladler width=320 {
        vstack gap=sm pad=md {
          text "Appearance" role=heading
          toggle bind=$ui.dark label="Dark mode"
          select bind=$ui.theme label="Theme" options=["Sand", "Sea", "Forest"]
        }
      }
    }
    option "titlebar" title="In the title bar" pros=["One click from every page"] cons=["Takes room from search"] {
      frame kit=kladler width=320 {
        bar {
          text "Shop" role=heading
          spacer
          toggle bind=$ui.dark label="Dark"
        }
        vstack gap=xs pad=md {
          text "Your orders" role=title
          text "Three orders this month" role=muted
        }
      }
    }
  }
}`;
const { surface } = parseAndValidateSurface(SWITCH);
if (!surface) throw new Error("The demo's surface doesn't parse");
/** The surface where Claude asks where the switch goes. */
export const openSwitch = {
  type: "CUSTOM",
  name: SURFACE_EVENTS.OPEN,
  value: {
    id: "switch",
    rev: 1,
    surface,
    summary: extractSurfaceSummary(surface),
    data: {},
    asker: { kind: "main" },
    openedAt: now,
  },
};
/** The same question in Needs you's queue, as main puts it there while it waits. */
export const switchWaits: Waiting[] = [
  {
    sessionId: started.id,
    since: now,
    card: {
      kind: "surface",
      id: "switch",
      title: "Where the switch goes",
      slot: "stage",
      asker: "Main",
      confidence: "medium",
      recommended: "appearance",
      choices: [
        { id: "appearance", title: "In Appearance" },
        { id: "titlebar", title: "In the title bar" },
      ],
      multi: false,
      openedAt: now,
    },
  },
];
export const closeSwitch = { type: "CUSTOM", name: SURFACE_EVENTS.CLOSE, value: { id: "switch" } };

/** What the other sessions ask meanwhile. */
export const waiting: Waiting[] = [
  {
    sessionId: "2",
    since: now - 2 * MIN,
    card: {
      id: "tries",
      kind: "question",
      questions: [
        {
          question: "How long should a failed webhook be retried?",
          header: "Retries",
          multiSelect: false,
          options: [
            { label: "One hour", description: "Five tries. A longer outage loses events." },
            { label: "One day (Recommended)", description: "Eight tries, further and further apart." },
            { label: "Until it works", description: "Nothing is lost, but the queue can grow." },
          ],
        },
      ],
    },
  },
  {
    sessionId: "1",
    since: now - MIN,
    card: { id: "mail", kind: "approval", tool: "Bash", detail: "npm test -- refund-email", rule: null },
  },
];

const add = (text: string, n: number) => ({ kind: "add" as const, text, new: n });
const ctx = (text: string, o: number, n: number) => ({ kind: "context" as const, text, old: o, new: n });
const del = (text: string, o: number) => ({ kind: "del" as const, text, old: o });
type Line = FileDiff["hunks"][number]["lines"][number];
/** A file with one hunk from line `at`, counted from its lines. */
const file = (path: string, status: FileDiff["status"], at: number, lines: Line[]): FileDiff => {
  const added = lines.filter((l) => l.kind === "add").length;
  const removed = lines.filter((l) => l.kind === "del").length;
  const context = lines.length - added - removed;
  return {
    path,
    status,
    binary: false,
    added,
    removed,
    blob: `blob-${path}`,
    hunks: [{ oldStart: at, oldLines: context + removed, newStart: at, newLines: context + added, section: "", lines }],
  };
};
/** What the session changed, for its Review tab. */
const diffs: FileDiff[] = [
  file("src/settings/Appearance.tsx", "modified", 12, [
    ctx("export function Appearance() {", 12, 12),
    del("  const { theme } = useSettings();", 13),
    add("  const { theme, setTheme } = useSettings();", 13),
    ctx("  return (", 14, 14),
    ctx('    <Section title="Appearance">', 15, 15),
    add("      <Switch", 16),
    add('        label="Dark mode"', 17),
    add('        checked={theme === "dark"}', 18),
    add('        onChange={(on) => setTheme(on ? "dark" : "light")}', 19),
    add("      />", 20),
    ctx("      <ThemePicker />", 16, 21),
    ctx("    </Section>", 17, 22),
  ]),
  file("src/settings/useSettings.ts", "modified", 8, [
    ctx('  const [theme, setTheme] = useStored<Theme>("theme", "light");', 8, 8),
    add("  useEffect(() => {", 9),
    add("    document.documentElement.dataset.theme = theme;", 10),
    add("  }, [theme]);", 11),
    ctx("  return { theme, setTheme };", 9, 12),
  ]),
  file("src/theme.css", "modified", 1, [
    ctx(":root {", 1, 1),
    ctx("  --surface: #ffffff;", 2, 2),
    ctx("}", 3, 3),
    add(':root[data-theme="dark"] {', 4),
    add("  --surface: #1e1e2e;", 5),
    add("  --text: #cdd6f4;", 6),
    add("}", 7),
  ]),
  file("tests/Appearance.test.tsx", "added", 1, [
    add('it("turns dark mode on from Appearance", async () => {', 1),
    add("  render(<Appearance />);", 2),
    add('  await user.click(screen.getByRole("switch", { name: "Dark mode" }));', 3),
    add('  expect(document.documentElement.dataset.theme).toBe("dark");', 4),
    add("});", 5),
  ]),
];

/** The change in the pull request the demo opens. */
const pullDiffs: FileDiff[] = [
  file("src/payments/PaymentRetryWorker.ts", "added", 1, [
    add("export async function retryDue(now: Date) {", 1),
    add("  for await (const job of retryQueue.due(now)) {", 2),
    add("    const order = await orders.get(job.orderId);", 3),
    add("    const charge = await psp.charge(order);", 4),
    add("    if (charge.ok) await orders.markPaid(order);", 5),
    add("    else await again(job, charge.code);", 6),
    add("  }", 7),
    add("}", 8),
  ]),
  file("src/payments/retryPolicy.ts", "added", 1, [
    add("export const policy = {", 1),
    add("  maxTries: 3,", 2),
    add("  waits: [minutes(1), minutes(10), hours(1)],", 3),
    add("};", 4),
  ]),
  file("src/checkout/chargeOrder.ts", "modified", 20, [
    ctx("  const charge = await psp.charge(order);", 20, 20),
    ctx("  if (charge.ok) return orders.markPaid(order);", 21, 21),
    add("  if (isRetryable(charge.code)) {", 22),
    add("    await retryQueue.add(order.id);", 23),
    add('    return orders.setStatus(order.id, "pending");', 24),
    add("  }", 25),
    ctx("  throw new PaymentFailed(charge.code);", 22, 26),
  ]),
];
const pulls: InboxPull[] = pullList(now).map(({ viewed, ...p }) =>
  p.title === PULL
    ? {
        ...p,
        about: {
          description: "Cards declined for a temporary reason are tried again, so the order isn't lost.",
          workItems: [{ id: 9012, title: "Retry declined card payments" }],
          titlesError: null,
        },
        stats: { files: 3, added: 16, removed: 0 },
        comments: { open: 0, yours: { answered: 0, all: 0 } },
        firstRead: {
          state: "read",
          read: {
            summary: "Cards declined for a temporary reason are tried again before the order is cancelled.",
            order: [{ path: "src/payments/PaymentRetryWorker.ts", why: "It charges the card." }],
            comments: [
              {
                path: "src/payments/PaymentRetryWorker.ts",
                line: 4,
                text: "If the order was paid while it waited, this charges the card again. Check its status first?",
              },
            ],
            signals: { minutes: 8, likelyBugs: 1, testsAdded: false },
            chapters: [
              {
                title: "The queue and its policy",
                story: "A declined card's order goes in a queue.",
                note: "",
                paths: ["src/checkout/chargeOrder.ts", "src/payments/retryPolicy.ts"],
                minutes: 3,
              },
              {
                title: "The worker",
                story: "It charges the orders that are due.",
                note: "Read this one carefully: it can charge twice.",
                paths: ["src/payments/PaymentRetryWorker.ts"],
                minutes: 5,
              },
            ],
            walk: {
              lead: "A declined card no longer fails the order. It waits as pending while the shop tries again.",
              steps: [
                {
                  title: "A decline can now wait",
                  text: "Some declines are temporary. Those orders go in a queue and stay pending.",
                  path: "src/checkout/chargeOrder.ts",
                  from: 20,
                  to: 26,
                  notes: [{ line: 24, text: "A new status. Other code has to know about it." }],
                  remark: null,
                },
                {
                  title: "The policy says when to try again",
                  text: "Three more tries, with a longer wait each time.",
                  path: "src/payments/retryPolicy.ts",
                  from: 1,
                  to: 4,
                  notes: [{ line: 3, text: "The last try is 1 h 11 min after checkout." }],
                  remark: null,
                },
                {
                  title: "The worker tries the card again",
                  text: "Every minute it takes the orders that are due and charges each one.",
                  path: "src/payments/PaymentRetryWorker.ts",
                  from: 1,
                  to: 8,
                  notes: [{ line: 4, text: "It charges without reading the order's status." }],
                  remark: { kind: "bug", text: "An order paid while it waited is charged twice." },
                },
              ],
            },
          },
        },
      }
    : { ...p, ...(viewed && { viewed }) },
);

const day = (days: number) => new Date(now + days * DAY).toISOString().slice(0, 10);
/** Days since this week's Monday: the sprint's second week. */
const weekday = (new Date(now).getUTCDay() + 6) % 7;
const TEAM = "Payments";
const item = (id: number) => `https://dev.azure.com/contoso/shop/_workitems/edit/${id}`;
const STATES = { proposed: "New", inProgress: "Active", resolved: "In review", finished: "Closed" } as const;
/** A sprint item or task, last changed `days` ago; a task is on the board in its state's column. */
const work = (id: number, title: string, category: keyof typeof STATES, days: number, who: string | null) => ({
  id,
  type: "User Story",
  title,
  state: STATES[category],
  category,
  assigned: who === null ? null : { name: who, me: who === "Alex L." },
  changed: new Date(now - days * DAY).toISOString(),
  blocked: false,
  column: STATES[category],
  url: item(id),
});
const story = (
  id: number,
  title: string,
  category: keyof typeof STATES,
  who: string,
  tasks: ReturnType<typeof work>[],
) => ({
  ...work(id, title, category, 0, who),
  column: null,
  epic: null,
  tasks: tasks.map((t) => ({ ...t, type: "Task" })),
});
const thisSprint = {
  id: "s51",
  name: "Sprint 51",
  path: "shop\\Sprint 51",
  start: day(-weekday - 7),
  finish: day(4 - weekday),
  when: "current" as const,
};
const sprint: SprintFound = {
  team: { organization: "contoso", projectId: "p1", project: "shop", id: "t1", name: TEAM },
  sprints: [thisSprint],
  sprint: {
    ...thisSprint,
    days: { gone: Math.min(5 + weekday, 10), all: 10 },
    stillBefore: day(-3),
    columns: Object.values(STATES).map((name) => ({ name, done: name === "Closed" })),
    items: [
      story(9031, "Saved cards for returning customers", "inProgress", "Alex L.", [
        work(9035, "Say when a card has expired", "proposed", 2, null),
        work(9033, "Ask before a card is saved", "inProgress", 0, "Anna L."),
        work(9034, "Remove a saved card", "resolved", 0, "Alex L."),
        work(9032, "Keep the card's last four digits", "finished", 1, "Alex L."),
      ]),
      story(9012, "Retry declined card payments", "inProgress", "Anna L.", [
        work(9014, "Show pending orders to support", "proposed", 1, "Jonas B."),
        work(9013, "Try a declined card again", "resolved", 0, "Anna L."),
      ]),
      story(9047, "Show VAT per line on receipts", "inProgress", "Jonas B.", [
        work(9048, "Round VAT once per order", "inProgress", 0, "Jonas B."),
        work(9049, "Put VAT in the receipt email", "proposed", 1, null),
      ]),
    ],
  },
};
/** The sprint's picked task, as the panel beside the board reads it. */
const picked: WorkItemDetails = {
  organization: "contoso",
  project: "shop",
  id: 9035,
  type: "Task",
  title: "Say when a card has expired",
  state: "New",
  category: "proposed",
  assigned: null,
  rev: 3,
  sprint: `${TEAM}\\Sprint 51`,
  createdBy: { name: "Anna L." },
  description: {
    format: "html",
    text: "<div>A saved card that has expired still looks like one you can pay with. Say so on the card, and offer to add a new one.</div>",
  },
  criteria: null,
  steps: null,
  severity: null,
  foundIn: null,
  remaining: null,
  related: {
    parent: {
      organization: "contoso",
      id: 9031,
      type: "User Story",
      title: "Saved cards for returning customers",
      state: "Active",
      category: "inProgress",
      assigned: { name: "Alex L.", you: true },
      criteria: {
        format: "html",
        text: "<ul><li>A saved card shows its last four digits</li><li>An expired card can't be picked</li><li>A card can be removed</li></ul>",
      },
    },
    children: [],
  },
  comments: [],
  branches: [],
  pulls: [],
  morePulls: 0,
  attachments: [],
  failed: null,
  url: item(9035),
};
const mine = (
  id: number,
  type: string,
  title: string,
  category: WorkItemRow["category"],
  hours: number,
): WorkItemRow => ({
  organization: "contoso",
  project: "shop",
  id,
  type,
  title,
  state: category === "proposed" ? "New" : "Active",
  category,
  sprint: `${TEAM}\\Sprint 51`,
  changed: new Date(now - hours * 60 * MIN).toISOString(),
  url: item(id),
});
const at = new Date(now - MIN).toISOString();

/** The window as the demo opens: three sessions at work, and the folder in Claude Code's history to start in. */
export const start: BridgeData = {
  past: [
    {
      sessionId: "s",
      title: "shop-web",
      cwd: FOLDER,
      lastModified: now - 60 * MIN,
      gitBranch: "main",
      screens: 0,
      decisions: 0,
      repository: FOLDER,
      place: null,
    },
  ],
  sessions,
  said: {
    "1": [hello(FOLDER, "Say why in the refund email", 120_000)],
    "2": [hello("/Users/me/Projects/shop-api", "Retry failed webhooks", 210_000)],
    "3": [hello("/Users/me/Projects/docs-site", "Take the docs screenshots again", 64_000, false)],
  },
  waiting: [],
  inbox: { state: "synced", at, pulls, failures: [], error: null },
  work: {
    state: "synced",
    at,
    items: [
      mine(9031, "User Story", "Saved cards for returning customers", "inProgress", 2),
      mine(9052, "Bug", "The cart is empty after a sign-in", "inProgress", 5),
      mine(9034, "Task", "Remove a saved card", "inProgress", 7),
      mine(9061, "User Story", "Pay by invoice", "proposed", 30),
    ],
    failures: [],
    error: null,
    signInRefused: false,
    offline: false,
    next: null,
  },
  sprint,
  items: { [picked.id]: picked },
  diffs,
  pullDiffs,
};
