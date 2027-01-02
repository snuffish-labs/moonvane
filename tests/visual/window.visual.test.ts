import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type {
  InboxPull,
  SprintCategory,
  SprintFound,
  SprintName,
  StateCategory,
  WorkItemRow,
} from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { Card } from "@moonvane/core/protocol";
import { parseAndValidateSurface } from "@moonvane/dsl";
import axe from "axe-core";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { cartHello, emailHello, scrolledHello } from "../../src/renderer/example/cart.js";
import { file, line } from "../../src/renderer/example/diff-lines.js";
import { pullList } from "../../src/renderer/example/pull-list-data.js";
import { SLASH_COMMANDS } from "../../src/renderer/example/slash-commands.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import type { PastAsk, Waiting } from "../../src/shared/cards.js";
import type { PastDecision, PastSession } from "../../src/shared/ipc.js";
import { details } from "../renderer/devops/work-item-details.js";
import { brokenLabels } from "./labels.js";
import { launch } from "./pages.js";
import { now, past } from "./past-sessions.js";
import { settingsStub } from "./settings-bridge.js";
import { windowReady } from "./window-ready.js";

/**
 * Opens the built main window (`npm run build`'s dist/renderer) in Chromium at 1440×900 with no session running and
 * a typed stub of main's bridge, then screenshots each of its views in Mocha and Latte to dist/screenshots and runs axe
 * over each. A view that calls the bridge in a way the stub lacks shows as a page error, which fails the check.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

const LIMITER = `surface "rate-limit" title="Rate limiter for the export API" slot=stage {
  recommend "bucket" confidence=medium why="Exports come in bursts" cost="One Redis key per user"
  options {
    option "bucket" title="Token bucket" recommended=true pros=["Allows short bursts"] cons=["Needs a shared clock"]
    option "window" title="Fixed window" pros=["One counter"] cons=["Doubles the load at the edge"]
  }
}`;
const limiter = parseAndValidateSurface(LIMITER).surface;
if (!limiter) throw new Error("The example decision's surface doesn't parse");
const decisions: PastDecision[] = [
  {
    sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21",
    id: "rate-limit",
    topic: "Rate limiter for the export API",
    date: new Date(now).toISOString().slice(0, 10),
    at: now - 3 * 3_600_000,
    status: "active",
    picked: ["Token bucket"],
    recommendation: {
      choice: "Token bucket",
      confidence: "medium",
      why: "Exports come in bursts",
      cost: "One Redis key per user",
    },
    options: [
      { title: "Token bucket", pros: ["Allows short bursts"], cons: ["Needs a shared clock"], picked: true },
      { title: "Fixed window", pros: ["One counter"], cons: ["Doubles the load at the edge"], picked: false },
    ],
    comments: ["Fixed window: Too spiky at midnight"],
    note: "Keep the limit in config",
    dsl: LIMITER,
    surface: limiter,
    data: {},
  },
];

/** Each view, opened from the home screen with its keys, and what shows once it is open. */
const VIEWS: { name: string; keys: string[]; open: (page: Page) => Promise<void> }[] = [
  { name: "home", keys: [], open: (p) => p.locator(".kd-home h2").waitFor() },
  {
    name: "couldnt-be-shown",
    keys: [],
    open: async (p) => {
      await p.evaluate(`moonvane.history.list = () => {
        throw new TypeError("Cannot read properties of undefined (reading 'lastModified')");
      }`);
      await p.keyboard.press("Meta+h");
      await p.getByRole("button", { name: "What went wrong" }).click();
      await p.getByText(/It is in MoonVane's log/).waitFor();
    },
  },
  { name: "needs-you", keys: ["Meta+0"], open: (p) => p.getByRole("heading", { name: "Needs you" }).waitFor() },
  {
    name: "pull-requests",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByRole("heading", { name: "Pull requests" }).waitFor(),
  },
  {
    name: "devops",
    keys: ["Meta+Shift+d"],
    open: (p) => p.getByRole("heading", { name: "3 in progress, 1 to start next." }).waitFor(),
  },
  {
    name: "devops-sprint",
    keys: ["Meta+Shift+d"],
    open: async (p) => {
      await p.getByRole("tab", { name: "Sprint" }).click();
      await p.getByRole("button", { name: "Saved cards for returning customers" }).waitFor();
    },
  },
  {
    name: "devops-board",
    keys: ["Meta+Shift+d"],
    open: async (p) => {
      await p.getByRole("tab", { name: "Sprint" }).click();
      await p.getByText("Board", { exact: true }).click();
      await p.getByRole("region", { name: "In review" }).waitFor();
    },
  },
  {
    name: "devops-board-move",
    keys: ["Meta+Shift+d"],
    open: async (p) => {
      await p.getByRole("tab", { name: "Sprint" }).click();
      await p.getByText("Board", { exact: true }).click();
      await p.getByRole("button", { name: "Say when a card has expired" }).click();
      await p.getByRole("button", { name: /^Move/ }).click();
      await p.getByRole("menuitem", { name: "In review" }).waitFor();
    },
  },
  { name: "history", keys: ["Meta+h"], open: (p) => p.getByRole("heading", { name: "History" }).waitFor() },
  {
    name: "history-decision",
    keys: ["Meta+h"],
    open: async (p) => {
      await p.getByText(/^Decisions · /).click();
      await p.getByRole("heading", { name: "Your note" }).waitFor();
    },
  },
  {
    name: "history-nothing-found",
    keys: ["Meta+h"],
    open: async (p) => {
      await p.getByRole("searchbox").fill("nowhere to be found");
      await p.getByRole("button", { name: /^Clear the search/ }).waitFor();
    },
  },
  { name: "palette", keys: ["Meta+k"], open: (p) => p.getByRole("dialog").waitFor() },
  { name: "shortcuts", keys: ["?"], open: (p) => p.getByRole("dialog").waitFor() },
  {
    name: "leader",
    keys: ["Escape", " "],
    open: (p) => p.getByRole("dialog", { name: "Space: what comes next" }).waitFor(),
  },
  { name: "hints", keys: ["Escape", "f"], open: (p) => p.locator(".kd-hint").first().waitFor() },
  // The stub refuses light or dark, so Space t twice leaves two messages for Space e to list.
  {
    name: "messages",
    keys: ["Escape", " ", "t", " ", "t", " ", "e"],
    open: (p) => p.getByRole("dialog", { name: "Earlier messages" }).waitFor(),
  },
  {
    name: "command",
    keys: ["Escape", ":", "s", "e"],
    open: (p) => p.getByRole("listbox", { name: "Commands" }).waitFor(),
  },
];

const workItem = (id: number, type: string, state: string, category: StateCategory, hours: number): WorkItemRow => ({
  organization: "shop",
  project: "Payments",
  id,
  type,
  title: `Retry declined card payments, part ${id}`,
  state,
  category,
  sprint: "Payments\\Sprint 51",
  changed: new Date(now - hours * 3_600_000).toISOString(),
  url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
});

/** A sprint item or task, last changed `days` ago. */
const sprintWork = (id: number, title: string, category: SprintCategory, days: number, name: string | null) => ({
  id,
  type: "User Story",
  title,
  state: { proposed: "New", inProgress: "Active", resolved: "In review", finished: "Closed" }[category],
  category,
  assigned: name === null ? null : { name, me: name === "Sam Nord" },
  changed: new Date(now - days * 24 * 3_600_000).toISOString(),
  blocked: id === 9033,
  column: null,
  url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
});

const sprintName = (n: number, start: string, finish: string, when: SprintName["when"]): SprintName => ({
  id: `s${n}`,
  name: `Sprint ${n}`,
  path: `shop\\Sprint ${n}`,
  start,
  finish,
  when,
});
const inNow = sprintName(51, "2027-01-11", "2027-01-22", "current");

const sprint: SprintFound = {
  team: { organization: "shop", projectId: "p1", project: "shop", id: "t1", name: "Payments" },
  sprints: [
    sprintName(50, "2026-12-28", "2027-01-08", "past"),
    inNow,
    sprintName(52, "2027-01-25", "2027-02-05", "coming"),
  ],
  sprint: {
    ...inNow,
    days: { gone: 5, all: 10 },
    stillBefore: new Date(now - 3 * 24 * 3_600_000).toISOString().slice(0, 10),
    columns: [
      { name: "New", done: false },
      { name: "Active", done: false },
      { name: "In review", done: false },
      { name: "Closed", done: true },
    ],
    items: [
      {
        ...sprintWork(9055, "Alert on-call when the retry queue stands still", "inProgress", 6, "Anna Lind"),
        epic: null,
        tasks: [],
      },
      {
        ...sprintWork(9031, "Saved cards for returning customers", "inProgress", 0, "Sam Nord"),
        epic: null,
        tasks: [
          sprintWork(9032, "Keep the card's last four digits", "finished", 1, "Sam Nord"),
          sprintWork(9033, "Ask before a card is saved", "inProgress", 0, "Anna Lind"),
          sprintWork(9034, "Remove a saved card", "resolved", 0, "Sam Nord"),
          sprintWork(9035, "Say when a card has expired", "proposed", 2, null),
        ].map((t) => ({ ...t, column: t.state })),
      },
      {
        ...sprintWork(9001, "Upgrade to Node 22 in every pipeline", "finished", 2, "Anna Lind"),
        epic: null,
        tasks: [],
      },
    ],
  },
};

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4175, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await launch();
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

// Side by side, each on a page of its own: one at a time they take a sixth of this file, the longest there is.
describe.concurrent.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("the main window in %s", (mode, colorScheme) => {
  it("has a screenshot of each view and no serious or critical axe issues", async () => {
    // A Mac's keys (⌘), and reduced motion so spinners hold still and every run looks the same.
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme,
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const data: BridgeData = {
      past,
      decisions: JSON.stringify(decisions),
      sessions: [],
      waiting: [],
      inbox: { state: "signed-out" },
      work: {
        state: "synced",
        at: new Date(now - 60_000).toISOString(),
        items: [
          workItem(9012, "User Story", "Active", "inProgress", 2),
          workItem(9052, "Bug", "Active", "inProgress", 3),
          workItem(9106, "Task", "In review", "inProgress", 5),
          workItem(9108, "Task", "New", "proposed", 72),
          workItem(8412, "Task", "Active", "inProgress", 47 * 24),
        ],
        failures: [{ organization: "club", error: "Azure DevOps answered 503.", partial: false }],
        error: null,
        signInRefused: false,
        offline: false,
        next: null,
      },
      sprint,
      items: { 9035: details(9035, { title: "Say when a card has expired" }) },
      states: [
        { name: "New", category: "proposed" },
        { name: "Active", category: "inProgress" },
        { name: "In review", category: "resolved" },
        { name: "Closed", category: "finished" },
      ],
      sprints: [
        { kind: "sprint", name: "Sprint 52", path: "Payments\\Sprint 52" },
        { kind: "backlog", name: "Backlog", path: "Payments" },
      ],
      diffs: [],
    };
    await page.addInitScript(installBridge, data);
    const issues: string[] = [];
    const broken: string[] = [];
    for (const view of VIEWS) {
      await page.goto(url);
      await windowReady(page);
      for (const key of view.keys) await page.keyboard.press(key);
      await view.open(page);
      broken.push(...(await brokenLabels(page)).map((b) => `${view.name}: ${b}`));
      await page.screenshot({ path: resolve(shots, `window-${view.name}-${mode}.png`) });
      await page.addScriptTag({ content: axe.source });
      // A string script: tests typecheck without the DOM lib's window.axe.
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      issues.push(
        ...results.violations
          .filter((v) => v.impact === "serious" || v.impact === "critical")
          .flatMap((v) =>
            v.nodes.map((n) => `${view.name}: ${v.id} (${v.impact}): ${n.target.join(" ")} ${n.failureSummary ?? ""}`),
          ),
      );
    }
    await page.close();
    expect(errors).toEqual([]);
    expect(issues).toEqual([]);
    expect(broken).toEqual([]);
  }, 90_000);
});

describe("the palette's tabs", () => {
  const open = async (page: Page) => {
    await page.addInitScript(installBridge, {
      past,
      sessions: [],
      waiting: [],
      inbox: { state: "synced", at: new Date(now).toISOString(), pulls: pullList(now), failures: [], error: null },
      work: {
        state: "synced",
        at: new Date(now).toISOString(),
        items: [workItem(9012, "User Story", "Active", "inProgress", 2)],
        failures: [],
        error: null,
        signInRefused: false,
        offline: false,
        next: null,
      },
      diffs: [],
    } satisfies BridgeData);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+k");
    await page.getByRole("tab", { name: "Work items" }).waitFor();
  };
  const rows = (page: Page) =>
    page.getByRole("tab").evaluateAll((tabs) => new Set(tabs.map((t) => (t as HTMLElement).offsetTop)).size);

  it.each([
    { width: 1440, mode: "mocha", rows: 2 },
    { width: 1440, mode: "latte", rows: 2 },
    { width: 520, mode: "mocha", rows: 2 },
  ] as const)("keep each name on one line in a window $width wide in $mode", async ({ width, mode, rows: most }) => {
    const page = await browser.newPage({
      viewport: { width, height: 900 },
      colorScheme: mode === "mocha" ? "dark" : "light",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await open(page);
    // Every tab there is, with Pull requests and Work items synced.
    expect(await page.getByRole("tab").allTextContents()).toEqual([
      "All",
      "Needs you",
      "Sessions",
      "Surfaces and decisions",
      "Pull requests",
      "Work items",
      "Commands",
      "Settings",
      "Features",
    ]);
    expect(await rows(page)).toBe(most);
    expect(await brokenLabels(page)).toEqual([]);
    await page.screenshot({ path: resolve(shots, `window-palette-tabs-${width}-${mode}.png`) });
    // A count on each tab makes them wider.
    await page.locator(".kd-palette-find").fill("e");
    await page.getByRole("tab", { name: /^All \d/ }).waitFor();
    expect(await brokenLabels(page)).toEqual([]);
    await page.close();
  });
});

describe("the shortcuts sheet's scope tabs", () => {
  /** How many rows the tabs take, how many lines their tallest name takes, and how far the ⇥ chip is past the keys. */
  const layout = (page: Page) =>
    page.evaluate(() => {
      const tabs = [...document.querySelectorAll<HTMLElement>(".kd-keys-scopes .kd-segment")];
      const right = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().right ?? Number.NaN;
      const lines = tabs.map((tab) => {
        const name = document.createRange();
        name.selectNodeContents(tab.lastChild ?? tab);
        return name.getClientRects().length;
      });
      return {
        rows: new Set(tabs.map((tab) => tab.offsetTop)).size,
        lines: Math.max(...lines),
        chipPastKeys: Math.round(right(".kd-keys-scopes > .kd-kbd") - right(".kd-keys-row .kd-kbd")),
      };
    });

  it.each([
    { width: 1440, rows: 1 },
    { width: 520, rows: 2 },
  ])(
    "keep each name on one line in a window $width wide, with the ⇥ chip over the keys",
    async ({ width, rows }) => {
      // Scrollbars drawn, as on the Mac: the list's own must not push the keys out of line.
      const drawn = await chromium.launch({
        ignoreDefaultArgs: ["--hide-scrollbars"],
        ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      });
      try {
        const page = await drawn.newPage({ viewport: { width, height: 900 }, reducedMotion: "reduce" });
        await page.addInitScript(installBridge, {
          past,
          sessions: [],
          waiting: [],
          inbox: { state: "signed-out" },
          diffs: [],
        } satisfies BridgeData);
        await page.goto(url);
        await windowReady(page);
        for (const key of ["Escape", "?"]) await page.keyboard.press(key);
        const sheet = page.getByRole("dialog", { name: "Keyboard shortcuts" });
        await sheet.waitFor();
        // The picked tab is bolder, so wider: try each.
        for (const tab of await sheet.locator(".kd-segment").all()) {
          await tab.click();
          expect(await layout(page), (await tab.textContent()) ?? "").toEqual({ rows, lines: 1, chipPastKeys: 0 });
        }
      } finally {
        await drawn.close();
      }
    },
    60_000,
  );
});

/** The board Workspace · A's split: checkout-ui beside payment-api over webhooks, each saying one line on connecting. */
function splitData(): BridgeData {
  const said = (cwd: string, text: string) => [
    {
      type: "hello",
      context: { cwd, forkOf: null, sessionId: null },
      auth: "subscription",
      threadId: cwd,
      messages: [{ id: "m1", role: "assistant", parts: [{ type: "text", content: text }] }],
      cards: [],
      openScreens: [],
      busy: false,
      handover: null,
      stopped: false,
    },
  ];
  const pane = (id: string, s: string) => ({ kind: "pane" as const, id, tabs: [s], active: s });
  return {
    past,
    sessions: [
      { id: "1", title: "checkout-ui", cwd: "/Users/me/Projects/shop/web" },
      { id: "2", title: "payment-api", cwd: "/Users/me/Projects/shop/api" },
      { id: "3", title: "webhooks", cwd: "/Users/me/Projects/shop/hooks" },
    ].map((s) => ({ ...s, state: "running", startedAt: now - 3_600_000 })),
    said: {
      "1": said("/Users/me/Projects/shop/web", "Editing src/checkout/Summary.tsx."),
      "2": said("/Users/me/Projects/shop/api", "Added the refund endpoint. Its tests pass."),
      "3": said("/Users/me/Projects/shop/hooks", "One answer before I write the retry job."),
    },
    waiting: [],
    inbox: { state: "signed-out" },
    diffs: [],
    workspaces: [
      {
        id: "w1",
        root: {
          kind: "split",
          id: "s1",
          dir: "row",
          ratio: 0.5,
          a: pane("p1", "1"),
          b: { kind: "split", id: "s2", dir: "col", ratio: 0.5, a: pane("p2", "2"), b: pane("p3", "3") },
        },
        focus: "3",
      },
    ],
  };
}

describe("the work left in a session's folder", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)("ends the row's path line, which gives up its room first, in %s", async (mode, colorScheme) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme });
    const hello = (cwd: string, more: object) => [
      {
        type: "hello",
        context: { cwd, forkOf: null, sessionId: null },
        auth: "subscription",
        threadId: cwd,
        messages: [],
        cards: [],
        openScreens: [],
        busy: false,
        ...more,
      },
    ];
    const question = {
      kind: "question",
      id: "q1",
      sessionId: "1",
      questions: [
        { question: "Which page?", header: "Page", multiSelect: false, options: [{ label: "Home", description: "" }] },
      ],
    };
    const base = { state: "running", startedAt: now } as const;
    const long = "/Users/me/Projects/customers/contoso/web-shop-checkout";
    await page.addInitScript(installBridge, {
      past: [],
      sessions: [
        { ...base, id: "1", title: "Fix login redirect", cwd: "/Users/me/app", workLeft: { files: 3, commits: 0 } },
        { ...base, id: "2", title: "Export invoices", cwd: "/Users/me/shop", workLeft: { files: 5, commits: 1 } },
        {
          ...base,
          id: "3",
          title: "Tidy settings page",
          cwd: "/Users/me/moonvane",
          workLeft: { files: 3, commits: 2 },
        },
        { ...base, id: "4", title: "Update the README", cwd: "/Users/me/notes", done: true },
        { ...base, id: "5", title: "Speed up checkout", cwd: long, workLeft: { files: 128, commits: 12 } },
      ],
      said: {
        "1": hello("/Users/me/app", { cards: [question] }),
        "2": hello("/Users/me/shop", { busy: true }),
        "3": hello("/Users/me/moonvane", {}),
        "4": hello("/Users/me/notes", {}),
        "5": hello(long, {}),
      },
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
    } satisfies BridgeData);
    await page.goto(url);
    await windowReady(page);
    const row = (name: string) => page.locator(".kd-sidebar .kd-session", { hasText: name });
    await row("Tidy settings page").click();
    await row("Fix login redirect").getByText("Question").waitFor();
    await row("Export invoices").getByText("Working").waitFor();
    const words = (name: string) =>
      row(name)
        .getByRole("img")
        .evaluateAll((marks) => marks.map((m) => m.getAttribute("aria-label")));
    expect(await words("Fix login redirect")).toEqual(["3 files not committed"]);
    expect(await words("Export invoices")).toEqual(["5 files not committed", "1 commit not pushed"]);
    expect(await words("Update the README")).toEqual([]);
    // The long path is cut, and its counts end where the short ones' do.
    const ends = await page.locator(".kd-sidebar .kd-session-path").evaluateAll((lines) =>
      lines.flatMap((line) => {
        const last = line.querySelector(".kd-session-left:last-child")?.getBoundingClientRect();
        return last ? [line.getBoundingClientRect().right - last.right] : [];
      }),
    );
    expect(ends).toEqual([0, 0, 0, 0]);
    const where = row("Speed up checkout").locator(".kd-session-where");
    expect(await where.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await page.screenshot({ path: resolve(shots, `window-work-left-${mode}.png`) });
    await page.close();
  });
});

describe("how a done session's work was checked", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)("stands on its row after Done, wrapped rather than cut, in %s", async (mode, colorScheme) => {
    // Twice the pixels, so the sidebar can be enlarged beside its board.
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme, deviceScaleFactor: 2 });
    const hello = (cwd: string, more: object) => [
      {
        type: "hello",
        context: { cwd, forkOf: null, sessionId: null },
        auth: "subscription",
        threadId: cwd,
        messages: [],
        cards: [],
        openScreens: [],
        busy: false,
        ...more,
      },
    ];
    const question = {
      kind: "question",
      id: "q1",
      sessionId: "5",
      questions: [
        { question: "Which page?", header: "Page", multiSelect: false, options: [{ label: "Home", description: "" }] },
      ],
    };
    const done = { state: "running", startedAt: now, cwd: "/Users/me/moonvane", done: true } as const;
    await page.addInitScript(installBridge, {
      past: [],
      sessions: [
        { ...done, id: "1", title: "Earlier filters", checked: { tests: "passed", count: 212 } },
        { ...done, id: "2", title: "Sidebar counts", checked: { tests: "none" } },
        { ...done, id: "3", title: "Reply from Threads", checked: { tests: "failed" } },
        { ...done, id: "4", title: "Update the README", checked: null },
        { ...done, id: "5", title: "Payment retries", checked: { tests: "none" } },
      ],
      said: {
        "1": hello("/Users/me/moonvane", {}),
        "2": hello("/Users/me/moonvane", {}),
        "3": hello("/Users/me/moonvane", {}),
        "4": hello("/Users/me/moonvane", {}),
        "5": hello("/Users/me/moonvane", { cards: [question] }),
      },
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
    } satisfies BridgeData);
    await page.goto(url);
    await windowReady(page);
    const line = (name: string) =>
      page.locator(".kd-sidebar .kd-session", { hasText: name }).locator(".kd-session-status");
    await line("Payment retries").getByText("Question").waitFor();
    await page.locator(".kd-sidebar .kd-session", { hasText: "Sidebar counts" }).click();
    expect(await line("Earlier filters").textContent()).toBe("Done · tests ran after the last edit, 212 passed");
    expect(await line("Sidebar counts").textContent()).toBe("Done · no test run since the last edit");
    expect(await line("Reply from Threads").textContent()).toBe("Done · the last test run failed");
    // A session that edited nothing has nothing to check, and a question shows instead of Done.
    expect(await line("Update the README").textContent()).toBe("Done · now");
    expect(await line("Payment retries").textContent()).toBe("Question · now");
    for (const name of ["Earlier filters", "Sidebar counts", "Reply from Threads"]) {
      expect(
        await line(name).evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight),
      ).toBe(true);
    }
    // On the selected row's ground the words step back to stay readable, and the mark keeps the colour.
    const colours = (name: string) =>
      line(name).evaluate((el) => [
        getComputedStyle(el).color,
        getComputedStyle(el.querySelector("svg") as Element).color,
      ]);
    const [words, mark] = await colours("Earlier filters");
    expect(words).toBe(mark);
    const [picked, pickedMark] = await colours("Sidebar counts");
    expect(picked).not.toBe(pickedMark);
    await page.screenshot({ path: resolve(shots, `window-checked-${mode}.png`) });
    await page.close();
  });
});

describe("what changed since you looked at a session", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "stands on its row, whole, and main hears which session is looked at, in %s",
    async (mode, colorScheme) => {
      // Twice the pixels, so the sidebar can be enlarged beside its board.
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme, deviceScaleFactor: 2 });
      const hello = (cwd: string) => [
        {
          type: "hello",
          context: { cwd, forkOf: null, sessionId: null },
          auth: "subscription",
          threadId: cwd,
          messages: [],
          cards: [],
          openScreens: [],
          busy: false,
        },
      ];
      const base = { state: "running", startedAt: now, cwd: "/Users/me/moonvane" } as const;
      // The first began longest ago: the head names that time.
      const left = new Date(now).setHours(9, 53, 0, 0);
      const since = (added: number, removed: number, turns: number) => ({
        sinceLooked: { added, removed, turns, at: left + added * 1000 },
      });
      await page.addInitScript(installBridge, {
        past: [],
        sessions: [
          { ...base, id: "1", title: "Payment retries", ...since(182, 20, 4) },
          { ...base, id: "2", title: "Needs you groups", ...since(64, 12, 2) },
          { ...base, id: "3", title: "Sidebar counts", ...since(40, 3, 1) },
          { ...base, id: "4", title: "Reply from Threads", ...since(12, 0, 1) },
          { ...base, id: "5", title: "Earlier filters" },
        ],
        said: Object.fromEntries(["1", "2", "3", "4", "5"].map((id) => [id, hello("/Users/me/moonvane")])),
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
      } satisfies BridgeData);
      await page.goto(url);
      await windowReady(page);
      const row = (name: string) => page.locator(".kd-sidebar .kd-session", { hasText: name });
      const line = (name: string) => row(name).locator(".kd-session-since");
      await row("Payment retries").click();
      expect(await line("Payment retries").textContent()).toBe("+182 −20 since you looked · 4 turns");
      expect(await line("Reply from Threads").textContent()).toBe("+12 −0 since you looked · 1 turn");
      expect(await line("Earlier filters").count()).toBe(0);
      for (const name of ["Payment retries", "Needs you groups", "Sidebar counts", "Reply from Threads"]) {
        expect(await line(name).evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      }
      const looked = () => page.evaluate(() => (window as unknown as { looked: (string | null)[] }).looked.at(-1));
      expect(await looked()).toBe("1");
      await row("Sidebar counts").click();
      await expect.poll(looked).toBe("3");
      // Needs you is no session to look at.
      await page.locator(".kd-sidebar").getByText("Needs you", { exact: true }).click();
      await expect.poll(looked).toBeNull();
      await row("Payment retries").click();
      await expect.poll(looked).toBe("1");
      // The head counts the rows with a line, and stands whole under the heading in the sidebar's 240px.
      const head = page.locator(".kd-sidebar-head");
      const time = await page.evaluate(
        (at) => new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }),
        left + 12_000,
      );
      expect(await head.locator("p").textContent()).toBe(`4 moved since ${time}`);
      expect(await head.locator("p").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      const diff = page.locator(".kd-sidebar").getByRole("button", { name: /^Diff since I looked/ });
      expect(await diff.count()).toBe(1);
      const box = (el: Locator) => el.evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);
      const [under, words] = [await box(diff), await box(line("Payment retries"))];
      // Under the row's words, in their column, and inside the sidebar.
      expect(under.top).toBeGreaterThanOrEqual(words.bottom);
      expect(under.left).toBe(words.left);
      expect(under.right).toBeLessThanOrEqual((await box(page.locator(".kd-sidebar"))).right);
      await page.screenshot({ path: resolve(shots, `window-since-looked-${mode}.png`) });
      // The rail of a narrow window has rings only.
      await page.setViewportSize({ width: 900, height: 900 });
      await expect.poll(() => diff.isVisible()).toBe(false);
      await page.setViewportSize({ width: 1440, height: 900 });
      await diff.click();
      await expect
        .poll(() => page.getByRole("button", { name: "Since I looked", exact: true }).getAttribute("aria-pressed"))
        .toBe("true");
      await page.close();
    },
  );
});

describe("sessions whose work would conflict", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)("say so on their rows, each line whole beside its mark, in %s", async (mode, colorScheme) => {
    // Twice the pixels, so the sidebar can be enlarged beside its board.
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme, deviceScaleFactor: 2 });
    const hello = (cwd: string) => [
      {
        type: "hello",
        context: { cwd, forkOf: null, sessionId: null },
        auth: "subscription",
        threadId: cwd,
        messages: [],
        cards: [],
        openScreens: [],
        busy: false,
      },
    ];
    const base = { state: "running", startedAt: now } as const;
    const folder = (name: string) => `/Users/me/worktrees/${name}`;
    const files = ["src/renderer/needs-you/needs-you.ts"];
    const parted = "5d1e0c7a9b3f4e2d8c6a7b1f0e9d3c5b2a4f6e81";
    await page.addInitScript(installBridge, {
      past: [],
      sessions: [
        {
          ...base,
          id: "1",
          cwd: folder("sidebar-counts"),
          title: "Sidebar counts",
          wouldConflict: [{ session: "2", files, parted }],
        },
        {
          ...base,
          id: "2",
          cwd: folder("needs-you-groups"),
          title: "Needs you groups",
          wouldConflict: [{ session: "1", files: [...files, "README.md", "src/a.ts"], parted }],
        },
        {
          ...base,
          id: "3",
          cwd: "/Users/me/moonvane",
          title: "Payment retries",
          wouldConflict: [{ branch: "main", pull: 214, files: ["README.md"], parted }],
        },
        { ...base, id: "4", cwd: folder("earlier-filters"), title: "Earlier filters" },
      ],
      said: Object.fromEntries(
        ["sidebar-counts", "needs-you-groups", "earlier-filters"]
          .map((name, i) => [String(i === 2 ? 4 : i + 1), hello(folder(name))])
          .concat([["3", hello("/Users/me/moonvane")]]),
      ),
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
    } satisfies BridgeData);
    await page.goto(url);
    await windowReady(page);
    const named = (name: string) => ({
      has: page.locator(".kd-session-name", { hasText: new RegExp(`^${name}`) }),
    });
    const row = (name: string) => page.locator(".kd-sidebar .kd-session", named(name));
    const workspace = (name: string) => page.locator(".kd-sidebar .kd-workspace", named(name));
    const line = (name: string) => workspace(name).locator(".kd-workspace-under .kd-session-clash");
    const words = (name: string) => row(name).locator(".kd-session-clash");
    await row("Sidebar counts").click();
    expect(await line("Sidebar counts").textContent()).toBe("Would conflict with Needs you groups · needs-you.ts");
    expect(await line("Needs you groups").textContent()).toBe(
      "Would conflict with Sidebar counts · needs-you.ts and 2 more",
    );
    expect(await line("Payment retries").textContent()).toBe("Would conflict with main since PR 214 · README.md");
    expect(await line("Earlier filters").count()).toBe(0);
    for (const name of ["Sidebar counts", "Needs you groups", "Payment retries"]) {
      const fits = (el: Element) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight;
      expect(await line(name).evaluate(fits)).toBe(true);
      // The words wrap beside the mark, in the row's words' column.
      const mark = await line(name).locator("svg").boundingBox();
      const words = await line(name).boundingBox();
      expect(mark?.x).toBe(words?.x);
      expect(words?.height).toBeGreaterThan((mark?.height ?? 0) * 1.5);
    }
    // The row holds the same words for the rail, out of sight and out of the tree here.
    expect(await words("Needs you groups").isVisible()).toBe(false);
    await page.screenshot({ path: resolve(shots, `window-would-conflict-${mode}.png`) });
    // On the rail nothing stands under a row: the row keeps its rule and its height, and says the line itself.
    await page.setViewportSize({ width: 900, height: 900 });
    await expect.poll(() => line("Needs you groups").isVisible()).toBe(false);
    expect(await words("Needs you groups").textContent()).toBe(
      "Would conflict with Sidebar counts · needs-you.ts and 2 more",
    );
    const box = (name: string) => row(name).evaluate((el) => [el.clientHeight, getComputedStyle(el).borderBottomWidth]);
    expect(await box("Needs you groups")).toEqual(await box("Earlier filters"));
    await page.setViewportSize({ width: 1440, height: 900 });
    // Picking a line opens that session's Review on what its side changed since the two parted.
    await line("Needs you groups").click();
    expect(await row("Needs you groups").getAttribute("aria-current")).toBe("true");
    await expect
      .poll(() => page.getByRole("button", { name: "Since they parted", exact: true }).getAttribute("aria-pressed"))
      .toBe("true");
    await page.close();
  });

  it.each([
    ["mocha", "dark", "comfortable"],
    ["latte", "light", "comfortable"],
    ["mocha", "dark", "compact"],
  ] as const)(
    "take clicks over 24px where one row of text holds them, in %s, %s, %s",
    async (mode, colorScheme, density) => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme, deviceScaleFactor: 2 });
      // The sidebar at its widest.
      await page.addInitScript(() => localStorage.setItem("moonvane.size.sidebar", "400"));
      const base = { state: "running", startedAt: now } as const;
      const folder = (name: string) => `/Users/me/worktrees/${name}`;
      const files = ["src/renderer/needs-you/needs-you.ts"];
      const parted = "5d1e0c7a9b3f4e2d8c6a7b1f0e9d3c5b2a4f6e81";
      await page.addInitScript(installBridge, {
        past: [],
        sessions: [
          {
            ...{ ...base, id: "1", cwd: folder("sidebar-counts"), title: "Sidebar counts" },
            wouldConflict: [{ session: "2", files, parted }],
          },
          {
            ...{ ...base, id: "2", cwd: folder("needs-you-groups"), title: "Needs you groups" },
            wouldConflict: [
              { session: "1", files, parted },
              { branch: "main", pull: 214, files: ["README.md"], parted },
            ],
          },
          { ...base, id: "3", cwd: folder("payment-retries"), title: "Payment retries" },
        ],
        said: {},
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
      } satisfies BridgeData);
      await page.goto(url);
      await windowReady(page);
      if (density === "compact")
        await page.addStyleTag({ content: "html:root { --density: var(--density-compact); }" });
      const lines = page.locator(".kd-workspace-under .kd-session-clash");
      await expect.poll(() => lines.count()).toBe(3);
      await page.locator(".kd-sidebar .kd-session").first().click();
      const boxes = await lines.evaluateAll((all) =>
        all.map((el) => {
          const { top, bottom, height } = el.getBoundingClientRect();
          const row = el.closest(".kd-workspace")?.querySelector(".kd-session")?.getBoundingClientRect();
          return { top, bottom, height, row: row?.bottom ?? Number.POSITIVE_INFINITY };
        }),
      );
      for (const { top, height, row } of boxes) {
        // The browser lays out in 64ths of a pixel.
        expect(Math.round(height)).toBe(24);
        expect(top).toBeGreaterThanOrEqual(row);
      }
      // Two lines of one row stand on each other's edge.
      expect(boxes[2]?.top).toBeGreaterThanOrEqual(boxes[1]?.bottom ?? Number.POSITIVE_INFINITY);
      await page.screenshot({
        path: resolve(shots, `window-would-conflict-wide-${mode}-${density}.png`),
        clip: { x: 0, y: 0, width: 420, height: 520 },
      });
      await page.close();
    },
  );
});

describe("Review on what changed since two sessions parted", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)("opens at the file the line names, with every scope whole, in %s", async (mode, colorScheme) => {
    const page = await browser.newPage({
      ...{ viewport: { width: 1440, height: 700 }, colorScheme, deviceScaleFactor: 2 },
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const base = { state: "running", startedAt: now } as const;
    const parted = "5d1e0c7a9b3f4e2d8c6a7b1f0e9d3c5b2a4f6e81";
    const files = ["src/cart/total.ts"];
    const at = (diff: FileDiff, start: number, section: string): FileDiff => {
      const { lines = [] } = diff.hunks[0] ?? {};
      const [oldLines, newLines] = (["old", "new"] as const).map((side) => lines.filter((l) => side in l).length);
      const hunk = { oldStart: start, oldLines: oldLines ?? 0, newStart: start, newLines: newLines ?? 0 };
      return { ...diff, hunks: [{ ...hunk, section, lines }] };
    };
    const diffs = [
      at(
        file("src/cart/checkout.ts", "modified", 1, 0, [
          line("context", "export async function checkout(cart: Cart) {", 24, 24),
          line("context", "  const amount = total(cart.lines);", 25, 25),
          line("add", "  if (amount === 0) return free(cart);", undefined, 26),
          line("context", "  const paid = await pay(cart, amount);", 26, 27),
          line("context", "  return receipt(cart, paid);", 27, 28),
          line("context", "}", 28, 29),
        ]),
        24,
        "export async function checkout(cart: Cart) {",
      ),
      at(
        file("src/cart/total.ts", "modified", 3, 2, [
          line("context", "export function total(lines: Line[]): number {", 11, 11),
          line("context", "  let sum = 0;", 12, 12),
          line("context", "  for (const line of lines) {", 13, 13),
          line("del", "    sum += line.price * line.count;", 14),
          line("add", "    const price = line.price * (1 - line.discount);", undefined, 14),
          line("add", "    sum += price * line.count;", undefined, 15),
          line("context", "  }", 15, 16),
          line("del", "  return sum;", 16),
          line("add", "  return Math.max(sum, 0);", undefined, 17),
          line("context", "}", 17, 18),
        ]),
        11,
        "export function total(lines: Line[]): number {",
      ),
      at(
        file("README.md", "modified", 1, 0, [
          line("context", "## Discounts", 40, 40),
          line("context", "", 41, 41),
          line("add", "A line's discount is taken before the count.", undefined, 42),
        ]),
        40,
        "",
      ),
    ];
    await page.addInitScript(installBridge, {
      past: [],
      sessions: [
        {
          ...{ ...base, id: "1", link: "9f2c41d7", cwd: "/Users/me/shop-web", title: "Cart discounts" },
          wouldConflict: [{ session: "2", files, parted }],
        },
        {
          ...{ ...base, id: "2", link: "9f2c41d8", cwd: "/Users/me/worktrees/round-totals", title: "Round the totals" },
          wouldConflict: [{ session: "1", files, parted }],
        },
      ],
      said: {},
      waiting: [],
      inbox: { state: "signed-out" },
      diffs,
    } satisfies BridgeData);
    await page.goto(url);
    await windowReady(page);
    await page.getByRole("button", { name: "Would conflict with Round the totals · total.ts" }).click();
    const review = page.getByRole("region", { name: "Review changes" });
    const scopes = review.getByRole("group", { name: "Scope" });
    await expect
      .poll(() => scopes.getByRole("button", { name: "Since they parted" }).getAttribute("aria-pressed"))
      .toBe("true");
    const heading = () => review.getByRole("article", { name: "src/cart/total.ts" }).boundingBox();
    await expect.poll(async () => ((await heading())?.y ?? 900) < 400).toBe(true);
    await page.mouse.move(0, 0);
    // The code takes its colours a moment after its lines.
    const colours = () =>
      review.locator(".kd-diff-code").evaluateAll((all) => all.filter((el) => el.querySelector("span")).length);
    await expect.poll(colours).toBeGreaterThan(5);
    await page.screenshot({ path: resolve(shots, `review-since-they-parted-${mode}.png`) });
    // Seven scopes are wider than six: none is cut off in a small window either.
    await page.setViewportSize({ width: 700, height: 545 });
    const cut = () => scopes.evaluate((el) => el.scrollWidth > el.clientWidth);
    await expect.poll(cut).toBe(false);
    await page.screenshot({ path: resolve(shots, `review-since-they-parted-narrow-${mode}.png`) });
    await page.close();
  });
});

describe("a workspace laid out in panes", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "draws each pane's view inside its frame in %s, with no serious or critical axe issues",
    async (mode, colorScheme) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, splitData());
      await page.goto(url);
      await windowReady(page);
      // The split's row, once main's workspaces have come: before them, each session has a row of its own.
      await page.getByRole("button", { name: /webhooks \+2/ }).waitFor();
      await page.keyboard.press("Meta+1");
      await page.getByRole("region", { name: "webhooks pane" }).waitFor();
      await page.getByText("One answer before I write the retry job.").waitFor();
      const focusedIn = () =>
        page.evaluate(() => document.activeElement?.closest<HTMLElement>("[data-session]")?.dataset.session);
      // Opening a session leaves its message box alone; a click in the box of a quiet pane shows that one and types.
      expect(await focusedIn()).toBeUndefined();
      await page.locator("[data-session='2'] textarea.kd-composer-box").click();
      await page.locator(".kd-workspace-pane[data-focused][aria-label='payment-api pane']").waitFor();
      expect(await focusedIn()).toBe("2");
      await page.keyboard.press("Meta+1");
      await page.locator(".kd-workspace-pane[data-focused][aria-label='webhooks pane']").waitFor();
      // Each view lies in its frame, under the tab strip, and only the shown session's takes keys.
      const fits = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>(".kd-workspace-pane")].map((frame) => {
          const f = frame.getBoundingClientRect();
          const tabs = (frame.querySelector(".kd-workspace-tabs") as HTMLElement).getBoundingClientRect();
          const inside = [...document.querySelectorAll<HTMLElement>("[data-session]")].filter((v) => {
            const r = v.getBoundingClientRect();
            return !v.hidden && r.left >= f.left && r.right <= f.right && r.top >= tabs.bottom && r.bottom <= f.bottom;
          });
          return [frame.getAttribute("aria-label"), inside.map((v) => v.hasAttribute("data-quiet"))];
        }),
      );
      expect(fits).toEqual([
        ["checkout-ui pane", [true]],
        ["payment-api pane", [true]],
        ["webhooks pane", [false]],
      ]);
      await page.screenshot({ path: resolve(shots, `window-panes-${mode}.png`) });
      // A tab shows its session: its pane takes the outline and the keys.
      await page.getByRole("tab", { name: "payment-api" }).click();
      await page.locator(".kd-workspace-pane[data-focused][aria-label='payment-api pane']").waitFor();
      expect(await focusedIn()).toBeUndefined();
      await page.addScriptTag({ content: axe.source });
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      const issues = results.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(" ")}`));
      await page.close();
      expect(errors).toEqual([]);
      expect(issues).toEqual([]);
    },
    60_000,
  );

  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "opens Space w's pane keys and moves a session to a side of the layout in %s, with no serious or critical axe issues",
    async (mode, colorScheme) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const data = splitData();
      const pane = (id: string, s: string) => ({ kind: "pane" as const, id, tabs: [s], active: s });
      // Webhooks along the whole right, as main lays it out after Space w L.
      const moved = {
        id: "w1",
        root: {
          kind: "split" as const,
          id: "s3",
          dir: "row" as const,
          ratio: 0.65,
          a: {
            kind: "split" as const,
            id: "s1",
            dir: "row" as const,
            ratio: 0.5,
            a: pane("p1", "1"),
            b: pane("p2", "2"),
          },
          b: pane("p4", "3"),
        },
        focus: "3",
      };
      await page.addInitScript(installBridge, { ...data, moved: [moved] });
      await page.goto(url);
      await windowReady(page);
      await page.getByRole("button", { name: /webhooks \+2/ }).waitFor();
      await page.keyboard.press("Meta+1");
      await page.getByRole("region", { name: "webhooks pane" }).waitFor();
      await page.keyboard.press("Escape");
      await page.keyboard.press(" ");
      await page.keyboard.press("w");
      const panel = page.getByRole("dialog", { name: "Space w: Panes" });
      await panel.waitFor();
      await page.screenshot({ path: resolve(shots, `window-pane-keys-${mode}.png`) });
      await page.addScriptTag({ content: axe.source });
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      const issues = results.violations
        .filter((v) => v.impact === "serious" || v.impact === "critical")
        .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(" ")}`));
      await page.keyboard.press("Shift+L");
      await panel.waitFor({ state: "detached" });
      // The webhooks pane now runs the whole height at the right, the other two beside it.
      await page.waitForFunction(() => document.querySelectorAll(".kd-workspace-divider").length === 2);
      const order = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>(".kd-workspace-pane")]
          .map((p) => ({ name: p.getAttribute("aria-label"), box: p.getBoundingClientRect() }))
          .sort((a, b) => a.box.left - b.box.left)
          .map((p) => [p.name, Math.round(p.box.height)]),
      );
      const moves = await page.evaluate("window.moves");
      await page.screenshot({ path: resolve(shots, `window-pane-moved-${mode}.png`) });
      await page.close();
      expect(moves).toEqual([["3", { row: "w1", side: "right" }]]);
      expect(order.map(([name]) => name)).toEqual(["checkout-ui pane", "payment-api pane", "webhooks pane"]);
      expect(new Set(order.map(([, height]) => height)).size).toBe(1);
      expect(errors).toEqual([]);
      expect(issues).toEqual([]);
    },
    60_000,
  );
});

describe("the title bar in a narrow window", () => {
  it("keeps the session's name whole: the search gives way first, then the folder", async () => {
    // Wide enough for all of them, with the search in the middle.
    const page = await browser.newPage({ viewport: { width: 1600, height: 800 }, reducedMotion: "reduce" });
    const data: BridgeData = {
      ...splitData(),
      sessions: [
        { id: "1", title: "Cart total rounding", cwd: "/Users/me/shop-web", state: "running", startedAt: Date.now() },
      ],
      waiting: [
        {
          sessionId: "1",
          card: { id: "c1", kind: "approval", tool: "Bash", detail: "npm test", rule: null },
          since: Date.now(),
        },
      ],
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("ControlOrMeta+1");
    const width = (selector: string) => page.locator(selector).evaluate((el) => el.getBoundingClientRect().width);
    const [name, folder] = [await width(".kd-crumb-title"), await width(".kd-crumb-place")];
    expect(await width(".kd-titlebar-search")).toBe(320);
    for (const w of [960, 900, 800, 720, 640]) {
      await page.setViewportSize({ width: w, height: 800 });
      await expect.poll(() => width(".kd-crumb-title")).toBe(name);
      expect(await width(".kd-titlebar-search")).toBeLessThan(320);
      expect(await page.locator('.kd-crumb [data-opens="app"]').isVisible()).toBe(w >= 800);
      expect(await page.locator(".kd-titlebar-ways").isVisible()).toBe(w >= 720);
      if (w > 800) expect(await width(".kd-crumb-place")).toBe(folder);
      else expect(await width(".kd-crumb-place")).toBeLessThanOrEqual(folder);
      // Nothing runs into what stands beside it.
      const edges = await page.evaluate(() =>
        [".kd-crumb > :last-child", ".kd-titlebar-search", ".kd-titlebar-end"].map((s) => {
          const { left, right } = document.querySelector(s)?.getBoundingClientRect() ?? new DOMRect();
          return { left, right };
        }),
      );
      expect(edges[1]?.left).toBeGreaterThanOrEqual(edges[0]?.right ?? Number.NaN);
      expect(edges[2]?.left).toBeGreaterThanOrEqual(edges[1]?.right ?? Number.NaN);
      expect(edges[2]?.right).toBeLessThanOrEqual(w);
    }
    await page.close();
  }, 60_000);
});

describe("the sidebar's divider", () => {
  it("drags the sidebar wider, keeps it after a reload, and leaves the view its room in a narrow window", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));
    await page.addInitScript(installBridge, splitData());
    await page.goto(url);
    await windowReady(page);
    const divider = page.getByRole("separator", { name: /Resize sidebar/ });
    const widths = () =>
      page.evaluate(() =>
        [".kd-sidebar", ".kd-window-main"].map((s) => document.querySelector(s)?.getBoundingClientRect().width),
      );
    expect(await widths()).toEqual([240, 1200]);
    await page.mouse.move(240, 450);
    await page.mouse.down();
    await page.mouse.move(340, 450, { steps: 4 });
    await page.screenshot({ path: resolve(shots, "window-sidebar-wide.png") });
    await page.mouse.up();
    expect(await widths()).toEqual([340, 1100]);
    await page.reload();
    await windowReady(page);
    expect(await widths()).toEqual([340, 1100]);
    await page.setViewportSize({ width: 1000, height: 900 });
    await expect.poll(widths).toEqual([280, 720]);
    await page.setViewportSize({ width: 900, height: 900 });
    await expect.poll(widths).toEqual([52, 848]);
    expect(await divider.isVisible()).toBe(false);
    await page.setViewportSize({ width: 1440, height: 900 });
    await divider.dblclick();
    expect(await widths()).toEqual([240, 1200]);
    await page.close();
    expect(errors).toEqual([]);
  }, 60_000);

  it("snaps to the rail by its edge or ⇧⌘B, keeps it after a reload, and gives the view the space", async () => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
    await page.addInitScript(installBridge, splitData());
    await page.goto(url);
    await windowReady(page);
    const widths = () =>
      page.evaluate(() =>
        [".kd-sidebar", ".kd-window-main"].map((s) => document.querySelector(s)?.getBoundingClientRect().width),
      );
    const drag = async (from: number, to: number) => {
      await page.mouse.move(from, 450);
      await page.mouse.down();
      await page.mouse.move(to, 450, { steps: 4 });
      await page.mouse.up();
    };
    await drag(240, 300);
    await drag(300, 60);
    await expect.poll(widths).toEqual([52, 1228]);
    await page.reload();
    await windowReady(page);
    await expect.poll(widths).toEqual([52, 1228]);
    for (const colorScheme of ["dark", "light"] as const) {
      await page.emulateMedia({ colorScheme });
      await page.screenshot({
        path: resolve(shots, `window-rail-1280-${colorScheme === "dark" ? "mocha" : "latte"}.png`),
      });
    }
    await page.keyboard.press("ControlOrMeta+Shift+B");
    await expect.poll(widths).toEqual([300, 980]);
    await page.keyboard.press("ControlOrMeta+Shift+B");
    await drag(52, 260);
    await expect.poll(widths).toEqual([260, 1020]);
    await page.close();
  }, 60_000);

  it("keeps what you read at the chat's top when the sidebar folds and unfolds", async () => {
    const page = await browser.newPage({ viewport: { width: 960, height: 500 }, reducedMotion: "reduce" });
    const now = Date.now();
    const data: BridgeData = {
      sessions: [{ id: "1", title: "checkout", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now }],
      past: [],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [scrolledHello(now, false)] },
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    const log = page.locator(".kd-chat:visible");
    const marked = log.getByText("Every line is rounded down first.");
    await marked.waitFor();
    /** How far the marked line is under the log's top. */
    const place = async () => ((await marked.boundingBox())?.y ?? 0) - ((await log.boundingBox())?.y ?? 0);
    const chatWidth = () => log.evaluate((el) => el.clientWidth);
    const by = (await place()) + 8;
    await log.evaluate((el, by) => el.scrollBy(0, by), by);
    await expect.poll(place).toBeCloseTo(-8, 0);
    const narrow = await chatWidth();
    const scrolled = await log.evaluate((el) => el.scrollTop);
    await page.keyboard.press("ControlOrMeta+Shift+B");
    await expect.poll(chatWidth).toBeGreaterThan(narrow);
    await expect.poll(async () => Math.abs((await place()) + 8)).toBeLessThan(5);
    // The lines over it wrapped anew, so staying at the top took a scroll.
    expect(await log.evaluate((el) => el.scrollTop)).toBeLessThan(scrolled);
    await page.keyboard.press("ControlOrMeta+Shift+B");
    await expect.poll(chatWidth).toBe(narrow);
    await expect.poll(async () => Math.abs((await place()) + 8)).toBeLessThan(5);
    // A drag changes the width in frame after frame, each with a scroll of its own.
    await page.setViewportSize({ width: 1120, height: 500 });
    await page.mouse.move(240, 250);
    await page.mouse.down();
    for (let x = 240; x <= 400; x += 8) {
      await page.mouse.move(x, 250);
      await page.evaluate(() => new Promise((next) => requestAnimationFrame(next)));
    }
    await page.mouse.up();
    await expect.poll(async () => Math.abs((await place()) + 8)).toBeLessThan(5);
    await page.close();
  }, 60_000);
});

describe("dragging a session", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "drops a tab on a pane's side and a slide-out member on its own row in %s, with no serious or critical axe issues",
    async (mode, colorScheme) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, splitData());
      await page.goto(url);
      await windowReady(page);
      await page.getByRole("button", { name: /webhooks \+2/ }).waitFor();
      await page.keyboard.press("Meta+1");
      const target = page.getByRole("region", { name: "payment-api pane" });
      await target.waitFor();
      const box = async (l: ReturnType<Page["locator"]>) => {
        const b = await l.boundingBox();
        if (!b) throw new Error("Nothing to drag to");
        return b;
      };
      const moves = () => page.evaluate(() => (window as unknown as { moves: unknown[] }).moves);
      const issues: string[] = [];
      const check = async (name: string) => {
        await page.screenshot({ path: resolve(shots, `window-drag-${name}-${mode}.png`) });
        await page.addScriptTag({ content: axe.source });
        const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
        issues.push(
          ...results.violations
            .filter((v) => v.impact === "serious" || v.impact === "critical")
            .flatMap((v) => v.nodes.map((n) => `${name}: ${v.id} (${v.impact}): ${n.target.join(" ")}`)),
        );
      };
      // A tab over the right edge of another pane: the right half shows it would split there.
      const tab = await box(page.getByRole("tab", { name: "checkout-ui" }));
      await page.mouse.move(tab.x + tab.width / 2, tab.y + tab.height / 2);
      await page.mouse.down();
      const pane = await box(target);
      await page.mouse.move(pane.x + pane.width - 20, pane.y + pane.height / 2, { steps: 8 });
      await page.locator(".kd-workspace-zone[data-zone='right']").getByText("Split right").waitFor();
      await check("pane");
      await page.mouse.up();
      expect(await moves()).toEqual([["1", { pane: "p2", zone: "right" }]]);
      await page.locator(".kd-workspace-drop").first().waitFor({ state: "detached" });
      // A member of the row's slide-out, onto "Drop here for its own row".
      await page.getByRole("button", { name: /webhooks \+2/ }).hover();
      const member = await box(page.locator(".kd-workspace-member", { hasText: "payment-api" }));
      await page.mouse.move(member.x + member.width / 2, member.y + member.height / 2);
      await page.mouse.down();
      await page.mouse.move(member.x + member.width / 2 + 20, member.y + member.height / 2 + 20, { steps: 4 });
      const own = page.getByText("Drop here for its own row");
      const spot = await box(own);
      await page.mouse.move(spot.x + spot.width / 2, spot.y + spot.height / 2, { steps: 8 });
      await page.locator(".kd-sidebar-own[data-over]").waitFor();
      await check("own");
      await page.mouse.up();
      expect(await moves()).toEqual([
        ["1", { pane: "p2", zone: "right" }],
        ["2", "own"],
      ]);
      await page.close();
      expect(errors).toEqual([]);
      expect(issues).toEqual([]);
    },
    60_000,
  );
});

describe("the session of your own pull request", () => {
  const yours: InboxPull = {
    organization: "contoso",
    project: "web",
    projectId: "p-web",
    repository: "web-shop",
    repositoryId: "r-web-shop",
    id: 1507,
    title: "Show retry status on the admin page",
    author: { id: "me", name: "Alex L." },
    created: new Date(now - 7_200_000).toISOString(),
    draft: false,
    source: "feature/admin-col",
    target: "main",
    head: "abc123".padEnd(40, "0"),
    conflicts: false,
    reviewers: [{ id: "jonas", name: "Jonas B.", vote: -5, required: true }],
    stats: { files: 2, added: 2, removed: 0 },
    comments: { open: 0, yours: { answered: 0, all: 0 } },
    tags: [],
    about: { description: "", workItems: [], titlesError: null },
    checks: { build: "passed", policies: { passed: 0, required: 0 }, list: [] },
    url: "https://dev.azure.com/contoso/web/_git/web-shop/pullrequest/1507",
    me: "me",
    askedAs: null,
    group: "yours",
    firstRead: null,
    toWorkThrough: 2,
  };
  const thread = (id: number, line: number, text: string) => ({
    id,
    status: "active" as const,
    path: "src/admin/AdminTable.tsx",
    line,
    removed: false,
    iteration: null,
    comments: [{ id: 1, author: "Jonas B.", text, published: new Date(now - 3_600_000).toISOString() }],
  });
  const cwd = "/Users/me/pull-clones/contoso/r-web-shop-fix-1507";
  const { organization, repositoryId, repository, source, id, title } = yours;

  it.each(["dark", "light"] as const)(
    "shows your pull request over its chat, and sends a fix to it (%s)",
    async (mode) => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: mode });
      const errors: string[] = [];
      page.on("pageerror", (err) => errors.push(err.message));
      await page.addInitScript(installBridge, {
        past: [],
        sessions: [{ id: "1", cwd: "/Users/me/Projects/shop", state: "running", startedAt: now }],
        waiting: [],
        inbox: { state: "synced", at: new Date(now).toISOString(), pulls: [yours], failures: [], error: null },
        diffs: [],
        pullDiffs: [
          {
            path: "src/admin/AdminTable.tsx",
            status: "modified",
            binary: false,
            added: 1,
            removed: 0,
            blob: "admin",
            hunks: [
              {
                oldStart: 48,
                oldLines: 0,
                newStart: 48,
                newLines: 1,
                section: "",
                lines: [{ kind: "add", new: 48, text: "const width = 96;" }],
              },
            ],
          },
        ],
        threads: [thread(1, 48, "Amount gets clipped at 1280px."), thread(2, 12, "Could support roles see this?")],
        own: {
          id: "2",
          cwd,
          state: "running",
          startedAt: now,
          own: { organization, repositoryId, repository, source, id, title },
          sinceLooked: { added: 12, removed: 3, turns: 1, at: now },
        },
        said: {
          "2": [
            {
              type: "hello",
              context: { cwd, forkOf: null, sessionId: null },
              auth: "subscription",
              threadId: "own",
              messages: [],
            },
          ],
        },
      } satisfies BridgeData);
      await page.goto(url);
      await page.locator(".kd-sidebar .kd-session").first().waitFor();
      await page
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^Pulls/ })
        .click();
      const author = page.getByRole("region", { name: "Your PR !1507" });
      const rows = page.locator(".kd-sidebar .kd-session");
      await page.getByRole("button", { name: /^Work through comments/ }).click();
      await author.getByText("Amount gets clipped at 1280px.").waitFor();
      // It opens to read; its session starts when you say so, under the page.
      expect(await rows.count()).toBe(1);
      await page.getByRole("button", { name: /^Start with Claude/ }).click();
      const row = rows.filter({ hasText: "!1507" });
      await row.waitFor();
      await page.getByRole("button", { name: "Pull request", exact: true }).waitFor();
      await author.getByText("Amount gets clipped at 1280px.").waitFor();
      expect(await row.getAttribute("aria-current")).toBe("true");
      expect(await row.locator(".kd-session-path").textContent()).toBe("web-shop @ feature/admin-col");
      await page.screenshot({ path: resolve(shots, `own-pull-${mode}.png`) });

      // Esc goes back to its row in the inbox, and opening it again shows the same session.
      await page.keyboard.press("Escape");
      await page.getByRole("button", { name: /^Work through comments/ }).click();
      await author
        .getByRole("button", { name: /^Fix in a session/ })
        .first()
        .click();
      await author.waitFor({ state: "detached" });
      expect(await rows.count()).toBe(2);
      await page.waitForFunction(() => {
        const heard = (window as unknown as { heard: [string, { type: string }][] }).heard;
        return heard.some(([to, msg]) => to === "2" && JSON.stringify(msg).includes("Amount gets clipped at 1280px."));
      });
      await page.getByRole("button", { name: "Pull request", exact: true }).waitFor();
      await page.screenshot({ path: resolve(shots, `own-pull-chat-${mode}.png`) });
      await page.getByRole("button", { name: "Pull request", exact: true }).click();
      await author.waitFor();
      // Another session and back: its row opens what you had open there.
      await rows.first().click();
      await row.click();
      await author.waitFor();
      await page.getByRole("button", { name: "Chat", exact: true }).click();
      await rows.first().click();
      await row.click();
      await page.getByRole("button", { name: "Pull request", exact: true }).waitFor();
      expect(await author.count()).toBe(0);
      // Read as a reviewer would, it asks the same session (⌘L).
      await page
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^Pulls/ })
        .click();
      await page.getByRole("button", { name: /^Start review/ }).click();
      const review = page.getByRole("region", { name: "Review !1507", exact: true });
      await review.getByRole("tab", { name: /^Files/ }).click();
      await review.getByRole("article").first().waitFor();
      expect(await rows.count()).toBe(2);
      await review.focus();
      await page.keyboard.press("ControlOrMeta+l");
      await page.keyboard.type("Why is the amount cut?");
      await page.screenshot({ path: resolve(shots, `own-pull-review-${mode}.png`) });
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => {
        const heard = (window as unknown as { heard: [string, { type: string }][] }).heard;
        return heard.some(([to, msg]) => to === "2" && JSON.stringify(msg).includes("Why is the amount cut?"));
      });
      // To the session's chat and back: the review is as it was left, with what was being typed.
      await page.keyboard.type("And on a phone");
      await page.getByRole("button", { name: "Chat", exact: true }).click();
      await review.waitFor({ state: "hidden" });
      await page.getByRole("button", { name: "Pull request", exact: true }).click();
      await review.waitFor();
      expect(await review.getByRole("textbox", { name: "Ask Claude about this PR" }).inputValue()).toBe(
        "And on a phone",
      );
      // Diff since I looked on its row opens the session's Review tab, from under the pull request.
      await page
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^Diff since I looked/ })
        .click();
      await review.waitFor({ state: "hidden" });
      await expect
        .poll(() => page.getByRole("button", { name: "Since I looked", exact: true }).getAttribute("aria-pressed"))
        .toBe("true");
      await page.close();
      expect(errors).toEqual([]);
    },
    30_000,
  );

  it.each(["dark", "light"] as const)(
    "needs you for a reviewer's comment, and says what an ended one never pushed (%s)",
    async (mode) => {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: mode });
      const errors: string[] = [];
      page.on("pageerror", (err) => errors.push(err.message));
      const about = { organization, repositoryId, repository, source, id, title };
      const over = { ...about, id: 1490, title: "Sort the orders by date", source: "feature/sort" };
      const base = { cwd, state: "running" as const, startedAt: now };
      const hello = (session: string) => ({
        type: "hello",
        context: { cwd, forkOf: null, sessionId: null },
        auth: "subscription",
        threadId: session,
        messages: [],
      });
      await page.addInitScript(
        installBridge,
        withEntries({
          past: [],
          sessions: [
            { ...base, id: "1", cwd: "/Users/me/Projects/shop" },
            { ...base, id: "2", own: about },
            { ...base, id: "3", own: over, ended: "completed", unpushed: { commits: 2, files: 0 } },
          ],
          own: { ...base, id: "2", own: about },
          waiting: [],
          inbox: { state: "synced", at: new Date(now).toISOString(), pulls: [yours], failures: [], error: null },
          comments: [
            {
              ...{ organization, repositoryId, repository, pull: id, title, thread: 2, comment: 1, author: "Jonas B." },
              ...{ text: "Could support roles see this?", path: "src/admin/AdminTable.tsx", line: 12 },
              published: new Date(now).toISOString(),
            },
          ],
          diffs: [],
          threads: [thread(1, 48, "Amount gets clipped at 1280px."), thread(2, 12, "Could support roles see this?")],
          said: { "1": [hello("1")], "2": [hello("2")], "3": [hello("3")] },
        }),
      );
      await page.goto(url);
      const row = (name: string) => page.locator(".kd-sidebar .kd-session", { hasText: name });
      await row("!1507").getByText("Needs you · 1 new comment").waitFor();
      await row("!1490").getByText("Completed · 2 commits not pushed").waitFor();
      await row("!1507").click();
      const author = page.getByRole("region", { name: "Your PR !1507" });
      const current = author.locator('[aria-current="true"]');
      await current.getByText("Could support roles see this?").waitFor();
      // Picked again after you moved on, it is back on the comment.
      await author.focus();
      await page.keyboard.press("k");
      await current.getByText("Amount gets clipped at 1280px.").waitFor();
      await row("!1507").click();
      await current.getByText("Could support roles see this?").waitFor();
      // A review you left for the chat comes back as it was, not the author view.
      await page
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^Pulls/ })
        .click();
      await page.getByRole("button", { name: /^Start review/ }).click();
      const review = page.getByRole("region", { name: "Review !1507", exact: true });
      await review.waitFor();
      await review.focus();
      await page.keyboard.press("ControlOrMeta+l");
      await page.keyboard.type("And on a phone");
      await page.getByRole("button", { name: "Chat", exact: true }).click();
      await review.waitFor({ state: "hidden" });
      await row("!1507").click();
      await review.waitFor();
      expect(await review.getByRole("textbox", { name: "Ask Claude about this PR" }).inputValue()).toBe(
        "And on a phone",
      );
      await row("!1490").click();
      await page.getByRole("button", { name: "Pull request", exact: true }).click();
      await page.getByText(/^Its session: 2 commits not pushed/).waitFor();
      await page.screenshot({ path: resolve(shots, `own-pull-ended-${mode}.png`) });
      await page.close();
      expect(errors).toEqual([]);
    },
    30_000,
  );
});

describe("home's folder menu", () => {
  it("keeps each folder on one line in a narrow window, with the full path on hover", async () => {
    const clone =
      "/Users/me/Library/Application Support/MoonVane/pull-clones/grutbildning/2c3e59ac-af1b-44a8-9e78-5715c2df44a6-pr-19574";
    const folders: PastSession[] = [
      {
        sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a20",
        title: "Review PR 19574",
        cwd: clone,
        lastModified: now - 3_600_000,
        gitBranch: null,
        screens: 0,
        decisions: 0,
        repository: clone,
        place: null,
      },
      ...past,
    ];
    const page = await browser.newPage({ viewport: { width: 720, height: 600 } });
    const data: BridgeData = { past: folders, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Control+o");
    const menu = page.getByRole("menu", { name: "Folder" });
    const rows = menu.locator(".kd-ctx-item");
    await rows.first().waitFor();
    const box = (el: Element) => {
      const { left, right, height } = el.getBoundingClientRect();
      return { left, right, height };
    };
    const inside = await menu.evaluate(box);
    expect(inside.left).toBeGreaterThanOrEqual(0);
    expect(inside.right).toBeLessThanOrEqual(720);
    const { height: line } = await rows.nth(1).evaluate(box);
    for (const row of await rows.all()) {
      // A row is as tall as one line, and nothing in it spills over its edges or into the next row.
      const edge = await row.evaluate(box);
      expect(edge.height).toBe(line);
      for (const part of await row.locator("span, kbd").all()) {
        const at = await part.evaluate(box);
        expect([at.height <= line, at.left >= edge.left, at.right <= edge.right]).toEqual([true, true, true]);
      }
    }
    expect(await rows.first().getAttribute("title")).toBe(clone);
    // Opened with its key, the menu has the focus, so a number picks a folder and isn't written in the message.
    const second = await rows.nth(1).locator(".kd-home-folder-name").textContent();
    await page.keyboard.press("2");
    await page.getByRole("heading", { name: `What’s next in ${second}?` }).waitFor();
    await page.keyboard.type("Hello");
    expect(await page.getByRole("textbox", { name: "Message Claude" }).inputValue()).toBe("Hello");
    await page.close();
  }, 30_000);
});

describe("home's message box", () => {
  it.each([1440, 720, 520])(
    "keeps its buttons on one row, inside the box, at %ipx",
    async (width) => {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      const long = { ...past[0], cwd: "/Users/me/Projects/the-shop-with-a-long-folder-name" } as PastSession;
      const data: BridgeData = { past: [long], sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] };
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await windowReady(page);
      const home = page.getByRole("region", { name: "New session" });
      const where = home.getByRole("button", { name: /^Where it runs/ });
      await where.click();
      const menu = page.getByRole("menu", { name: "Where it runs" });
      await menu.waitFor();
      await page.keyboard.press("2");
      const at = async (control: Locator) => {
        const box = await control.boundingBox();
        if (!box) throw new Error("A control of home's message box isn't shown");
        return { left: box.x, right: box.x + box.width, middle: Math.round(box.y + box.height / 2) };
      };
      const row = [
        await at(home.getByRole("button", { name: /^the-shop/ })),
        await at(home.getByRole("button", { name: /^Mode:/ })),
        await at(home.getByRole("button", { name: /^Model/ })),
        await at(where),
        await at(home.getByRole("button", { name: /^Open/ })),
      ];
      const frame = await at(home.locator(".kd-composer-frame"));
      expect(new Set(row.map((c) => c.middle)).size).toBe(1);
      // Each starts after the one before it ends, and the last ends inside the box.
      const edges = [frame.left, ...row.flatMap((c) => [c.left, c.right]), frame.right];
      expect(edges).toEqual(edges.toSorted((a, b) => a - b));
      expect(await brokenLabels(page)).toEqual([]);
      await page.screenshot({ path: resolve(shots, `home-row-${width}.png`) });
      await page.close();
    },
    30_000,
  );

  it("goes from where it runs to New plan with the keyboard alone", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const data: BridgeData = { past, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.getByRole("button", { name: /^Where it runs/ }).focus();
    await page.keyboard.press("Enter");
    const phases = page.getByRole("menuitem", { name: /^Run as phases/ });
    await phases.waitFor();
    await page.keyboard.press("ArrowUp");
    expect(await phases.getAttribute("data-highlighted")).not.toBeNull();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: /^New plan/ }).waitFor();
    await page.keyboard.press("n");
    await page.getByRole("dialog", { name: "New plan" }).waitFor();
    await page.close();
  }, 30_000);
});

describe("a past decision picked in the palette", () => {
  it("opens History on it, by click or ↵, and again while History is open", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const [first] = decisions;
    if (!first) throw new Error("The example has no decision");
    // Enough of them that the last is out of sight until it is picked.
    const topics = ["Rate limiter", "Cache", "Queue", "Retries", "Logging", "Sessions", "Uploads", "Search"];
    const many = [...topics, ...topics.map((t) => `${t} v2`)].map((topic, i) => ({
      ...first,
      id: `d${i}`,
      topic,
      at: first.at - i * 60_000,
      note: `About ${topic}`,
    }));
    const data: BridgeData = {
      past,
      decisions: JSON.stringify(many),
      sessions: [],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    const focused = () => page.evaluate(() => document.activeElement?.textContent);
    const pick = async (query: string) => {
      await page.keyboard.press("Meta+k");
      await page.locator(".kd-palette-find").fill(query);
      await page.locator(".kd-palette-item", { hasText: query }).first().waitFor();
    };
    const preview = page.getByRole("complementary", { name: "Preview" });

    await pick("Search v2");
    await page.locator(".kd-palette-item", { hasText: "Search v2" }).click();
    await preview.getByText("About Search v2").waitFor();
    await expect.poll(focused).toBe("Search v2");
    expect(await page.getByRole("radio", { name: /^Decisions/ }).isChecked()).toBe(true);
    const row = await page.locator(".kd-history-list li[data-picked]").boundingBox();
    expect(row && row.y >= 0 && row.y + row.height <= 900).toBe(true);
    // The picked row is the one marked, not the one the click left the pointer over once that moves away.
    await page.mouse.move(0, 0);
    const marked = () =>
      page
        .locator(".kd-history-list .kd-list-row")
        .evaluateAll((rows) =>
          rows
            .filter((r) => getComputedStyle(r).backgroundColor !== "rgba(0, 0, 0, 0)")
            .map((r) => r.querySelector(".kd-list-title")?.textContent),
        );
    expect(await marked()).toEqual(["Search v2"]);
    for (const mode of ["mocha", "latte"] as const) {
      await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
      await page.screenshot({ path: resolve(shots, `decision-from-palette-${mode}.png`) });
    }

    await pick("Uploads v2");
    await page.keyboard.press("Enter");
    await preview.getByText("About Uploads v2").waitFor();
    await expect.poll(focused).toBe("Uploads v2");

    // Its own key later finds History as you left it.
    await page.keyboard.press("Meta+0");
    await page.getByRole("heading", { name: "Needs you" }).waitFor();
    await page.keyboard.press("Meta+h");
    await preview.getByText("About Uploads v2").waitFor();
    await expect.poll(focused).toBe("Uploads v2");
    expect(await page.getByRole("radio", { name: /^Decisions/ }).isChecked()).toBe(true);
    await page.close();
    expect(errors).toEqual([]);
  });
});

describe("Needs you's Earlier list", () => {
  const ask = (id: string, kind: PastAsk["kind"], minutes: number, rest: Partial<PastAsk>): PastAsk => ({
    id,
    kind,
    asked: "Which layout should the session list use?",
    outcome: "answered",
    said: "One list, waiting first",
    sessionName: "Fix the Safari export button",
    cwd: "/Users/me/Projects/shop",
    claudeSession: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21",
    since: now - (minutes + 1) * 60_000,
    at: now - minutes * 60_000,
    ...rest,
  });
  const earlier: PastAsk[] = [
    ask("e1", "approval", 3, { asked: "Approve Bash?", outcome: "approved", said: "Always" }),
    ask("e2", "question", 12, {}),
    ask("e3", "approval", 40, { asked: "Approve Edit?", outcome: "denied", said: "Keep the old export for now" }),
    ask("e4", "screen", 95, { asked: "export-dialog.html", outcome: "expired", said: "A newer screen took its place" }),
    ask("e5", "trust", 300, {
      asked: "Load this folder's settings?",
      outcome: "dismissed",
      said: "The request was interrupted.",
      sessionName: "dotfiles",
      claudeSession: null,
    }),
  ];

  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "lists what left the queue below the empty state in %s",
    async (mode, colorScheme) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const data: BridgeData = {
        ...{ past, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [], earlier },
        around: {
          before: [{ role: "user", text: "Move the export button into the list's header." }],
          after: [{ role: "assistant", text: "One list, then. `ExportButton` goes in its header." }],
        },
      };
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+0");
      const list = page.getByRole("region", { name: "Earlier" });
      await list.waitFor();
      expect(await list.getByRole("button").count()).toBe(5);
      await page.screenshot({ path: resolve(shots, `window-needs-you-earlier-${mode}.png`) });
      // An approval's row, and what was said around it.
      await list.getByRole("button", { name: /^Approve Edit/ }).click();
      await page.getByRole("region", { name: "After it" }).getByText("ExportButton").waitFor();
      await page.screenshot({ path: resolve(shots, `window-needs-you-earlier-open-${mode}.png`) });
      await page.addScriptTag({ content: axe.source });
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      const issues = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      await page.close();
      expect(errors).toEqual([]);
      expect(issues.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    },
    60_000,
  );

  /** Needs you with 300 asks in Earlier, the oldest of them `Question 300`; every third is an approval. */
  async function openLong() {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const long = Array.from({ length: 300 }, (_, i) =>
      ask(`l${i}`, i % 3 === 0 ? "approval" : "question", i + 1, {
        asked: `Question ${i + 1}`,
      }),
    );
    const data: BridgeData = {
      past,
      sessions: [],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      earlier: long,
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+0");
    const list = page.getByRole("region", { name: "Earlier" });
    await list.waitFor();
    const oldest = list.getByRole("button", { name: /^Question 300\b/ });
    return { page, list, oldest, rows: list.getByRole("button") };
  }

  it("draws its rows as you scroll, and counts and narrows all of them (EL1)", async () => {
    const { page, list, oldest, rows } = await openLong();
    expect(await list.getByRole("heading").textContent()).toBe("Earlier 300");
    expect(await rows.count()).toBe(60);
    await rows.first().hover();
    // More rows come under the last ones before you reach them, so a wheel never stops at an end that isn't one.
    const scrolled = async () => {
      await page.mouse.wheel(0, 900);
      return oldest.count();
    };
    await expect.poll(scrolled, { interval: 50, timeout: 20_000 }).toBe(1);
    expect(await rows.count()).toBe(300);
    await page.locator(".kd-needs-chip", { hasText: "Approvals" }).click();
    expect(await list.getByRole("heading").textContent()).toBe("Earlier 100");
    await page.close();
  }, 60_000);

  it("reaches a row by the keys and by find while it isn't drawn yet (EL1)", async () => {
    const keys = await openLong();
    // G goes from the view to the end of the list.
    await keys.page.locator(".kd-window-main").focus();
    await keys.page.keyboard.press("Shift+G");
    expect(await keys.oldest.evaluate((el) => el === document.activeElement)).toBe(true);
    await keys.page.close();

    const find = await openLong();
    // Find loads after the window's first paint, so a press can come before it.
    const box = find.page.getByRole("textbox", { name: "Find", exact: true });
    const opened = async () => {
      if ((await box.count()) === 0) await find.page.keyboard.press("Meta+f");
      return box.count();
    };
    await expect.poll(opened).toBe(1);
    await find.page.keyboard.type("Question 300");
    const count = find.page.locator(".kd-find-count");
    await expect.poll(() => count.textContent()).toBe("1 of 1");
    await expect.poll(() => find.oldest.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight)).toBe(true);
    await find.page.keyboard.press("Escape");
    expect(await find.oldest.count()).toBe(1);
    await find.page.close();
  }, 60_000);

  it("shows a row's ask on one click, opens its session on two, and comes back to it far down (EL2)", async () => {
    const { page, list, oldest } = await openLong();
    const row = (n: number) => list.getByRole("button", { name: new RegExp(`^Question ${n}\\b`) });
    const isOpen = (n: number) => row(n).getAttribute("aria-current");
    // The example has no session to go to, and says so once one is asked for.
    const refused = page.getByText(/Couldn't reopen the session/);
    await row(2).click();
    expect(await isOpen(2)).toBe("true");
    await page.getByRole("region", { name: "Question · Fix the Safari export button" }).waitFor();
    expect(await refused.count()).toBe(0);
    await row(3).dblclick();
    await refused.first().waitFor();

    // From a row, the keys that go to another one show it.
    await page.keyboard.press("h");
    await page.keyboard.press("Shift+G");
    expect(await isOpen(300)).toBe("true");
    await page.keyboard.press("Meta+h");
    await list.waitFor({ state: "detached" });
    await page.keyboard.press("Meta+0");
    await list.waitFor();
    expect(await isOpen(300)).toBe("true");
    await expect.poll(() => oldest.evaluate((el) => el.getBoundingClientRect().bottom <= innerHeight)).toBe(true);

    // The rows after it still come as you scroll.
    await row(150).click();
    await page.keyboard.press("Meta+h");
    await list.waitFor({ state: "detached" });
    await page.keyboard.press("Meta+0");
    await expect.poll(() => isOpen(150)).toBe("true");
    expect(await oldest.count()).toBe(0);
    await row(150).hover();
    const scrolled = async () => {
      await page.mouse.wheel(0, 900);
      return oldest.count();
    };
    await expect.poll(scrolled, { interval: 50, timeout: 20_000 }).toBe(1);
    await page.close();
  }, 60_000);
});

describe("a surface in Needs you", () => {
  // The choices issue 717's screenshot showed, at the width it was taken.
  const waiting: Waiting[] = [
    {
      sessionId: "1",
      since: now - 3 * 60_000,
      card: {
        kind: "surface",
        id: "pr",
        title: "PR !19654 – reviewer feedback",
        slot: "stage",
        asker: "Main",
        confidence: "medium",
        recommended: "b",
        choices: [
          { id: "b", title: "Path B: merge as pilot, uploads as follow-up" },
          { id: "a", title: "Path A: build uploads in this PR" },
          { id: "f", title: "Adjust to Friday's decision" },
          {
            id: "u",
            title: "Merge feature/uploads-pilot-behind-the-flag-for-the-reviewers-who-asked-for-it-on-friday",
          },
        ],
        multi: false,
        openedAt: now - 3 * 60_000,
      },
    },
  ];

  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "lists long choices as rows, each with its key at the end of its title's line, in %s",
    async (mode, colorScheme) => {
      const page = await browser.newPage({
        viewport: { width: 980, height: 700 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const data: BridgeData = { past, sessions: [], waiting, inbox: { state: "signed-out" }, diffs: [] };
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+0");
      const card = page.getByRole("region", { name: "PR !19654 – reviewer feedback" });
      await card.waitFor();
      await page.screenshot({ path: resolve(shots, `window-needs-you-surface-${mode}.png`) });
      // Each key chip sits inside its row, level with the title's first line, at the row's right.
      const rows = await card.locator(".kd-choice").evaluateAll((all) =>
        all.map((row) => {
          const box = row.getBoundingClientRect();
          const title = row.querySelector(".kd-option-label")?.getBoundingClientRect();
          const key = row.querySelector(".kd-kbd")?.getBoundingClientRect();
          if (!title || !key) return null;
          return {
            inside: key.left >= box.left && key.right <= box.right && key.bottom <= box.bottom,
            onTitleLine: key.top < title.top + 24 && key.left >= title.right,
          };
        }),
      );
      expect(rows).toEqual(Array(4).fill({ inside: true, onTitleLine: true }));
      expect(await brokenLabels(page)).toEqual([]);
      await page.addScriptTag({ content: axe.source });
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      const issues = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      await page.close();
      expect(errors).toEqual([]);
      expect(issues.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    },
    60_000,
  );
});

it("allows with ⌘↵ while the message box's / menu is open", async () => {
  const card: Card = {
    id: "c",
    kind: "approval",
    tool: "Bash",
    detail: "npm run build",
    rule: "Bash(npm run build:*)",
  };
  const page = await browser.newPage({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" });
  await page.addInitScript(
    installBridge,
    withEntries({
      past: [],
      sessions: [{ id: "1", title: "Cart total rounding", cwd: "/Users/me/app", state: "running", startedAt: now }],
      waiting: [{ sessionId: "1", since: now, card }],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [{ ...cartHello(now, true), cards: [card], commands: SLASH_COMMANDS }] },
    }),
  );
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+1");
  const allow = page.getByRole("button", { name: /^Allow/ });
  await allow.waitFor();
  const box = page.getByRole("textbox", { name: "Message Claude" });
  await box.fill("/");
  await page.getByRole("option", { selected: true }).waitFor();
  // A card stands half a second before it takes the key.
  await page.waitForTimeout(600);
  await box.press("Meta+Enter");
  const answers = () =>
    page.evaluate(() =>
      (window as unknown as { heard: [string, { type: string }][] }).heard.filter(([, msg]) => msg.type === "answer"),
    );
  await expect.poll(answers).toEqual([["1", { type: "answer", id: "c", answer: { decision: "allow" } }]]);
  expect(await box.inputValue()).toBe("/");
  await page.close();
});

describe("Settings over what you were doing", () => {
  const session = { cwd: "/Users/me/app", state: "running", startedAt: now } as const;
  const open = async (waiting: BridgeData["waiting"]) => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await page.addInitScript(
      installBridge,
      withEntries({
        past: [],
        sessions: [{ ...session, id: "1", title: "Fix login redirect" }],
        waiting,
        inbox: { state: "signed-out" },
        diffs: [],
        said: { "1": [emailHello(now, false)] },
      }),
    );
    // The application menu's ⌘, as the window hears it.
    await page.addInitScript(`{
      window.moonvane.settings.onOpen = (fn) => {
        window.chooseSettings = fn;
        return () => {};
      };
    }`);
    await page.goto(url);
    await windowReady(page);
    return page;
  };

  it("keeps an answer half written in Needs you", async () => {
    const page = await open([
      {
        sessionId: "1",
        since: now,
        card: {
          kind: "question",
          id: "q1",
          questions: [
            {
              question: "Which page?",
              header: "Page",
              multiSelect: false,
              options: [{ label: "Home", description: "" }],
            },
          ],
        },
      },
    ]);
    await page.keyboard.press("Meta+0");
    const answer = page.getByRole("textbox", { name: "Other answer" });
    await answer.fill("The checkout");
    await page.evaluate(settingsStub);
    await page.evaluate("window.chooseSettings()");
    await page.getByRole("heading", { level: 1, name: "General" }).waitFor();
    expect(await answer.isVisible()).toBe(false);
    await page.locator(".kd-settings-section[aria-current]").press("Escape");
    await answer.waitFor();
    expect(await answer.inputValue()).toBe("The checkout");
    await page.close();
  });

  it("asks you to close an open sheet first, and leaves it as it is", async () => {
    const page = await open([]);
    await page.keyboard.press("Meta+1");
    await page.getByRole("button", { name: /Model, effort and mode/ }).click();
    await page.getByRole("button", { name: "Run as phases…" }).click();
    await page.getByRole("button", { name: /^New plan/ }).click();
    const goal = page.getByRole("textbox", { name: "What should be done at the end?" });
    await goal.fill("Orders in the customer's language");
    await page.evaluate("window.chooseSettings()");
    const notice = page.getByText("Close what is open here first, then open Settings.");
    await notice.waitFor();
    // The window hears ⌘K once the sheet has lost the focus. It closes, and Settings still doesn't open unseen.
    await page.evaluate("document.activeElement.blur()");
    await page.keyboard.press("Meta+k");
    await page.locator(".kd-palette-find").waitFor();
    await page.evaluate("window.chooseSettings()");
    await page.locator(".kd-palette-find").waitFor({ state: "detached" });
    expect(await goal.inputValue()).toBe("Orders in the customer's language");
    expect(await page.locator(".kd-settings-nav").count()).toBe(0);
    await page.close();
  });
});

describe("a session that is starting", () => {
  // Connected, but Claude Code hasn't said it runs on the subscription yet.
  const hello = {
    type: "hello",
    context: { cwd: "/Users/me/Projects/shop/web", forkOf: null, sessionId: null },
    auth: "starting",
    threadId: "t1",
    messages: [],
    cards: [],
    openScreens: [],
    busy: false,
    handover: null,
    stopped: false,
  };
  const data: BridgeData = {
    past,
    sessions: [{ id: "1", title: "checkout-ui", cwd: "/Users/me/Projects/shop/web", state: "running", startedAt: now }],
    said: {
      "1": [hello],
    },
    waiting: [],
    inbox: { state: "signed-out" },
    diffs: [],
  };

  /** The same session with a start that failed, whose checks then cover the view. */
  const failing = (from: BridgeData): BridgeData => ({
    ...from,
    said: { "1": [{ ...hello, auth: "failed", authError: "Not signed in" }] },
  });

  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "takes what you write while Claude Code starts in %s (%s), with the start as a line over the box",
    async (mode, colorScheme) => {
      const page = await browser.newPage({
        viewport: { width: 700, height: 700 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      await page.addInitScript(installBridge, planned);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      const line = page.locator(".kd-starting-line");
      await line.waitFor();
      expect(await page.locator(".kd-session-starting").count()).toBe(0);
      expect(await page.locator("[inert]").count()).toBe(0);
      await page.keyboard.press("Meta+l");
      await page.keyboard.insertText("Fix the cart");
      await page.keyboard.press("Enter");
      await page.getByText("Queued, goes in when Claude Code is ready").waitFor();
      await page.keyboard.insertText("And its tests");
      await page.screenshot({ path: resolve(shots, `window-session-starting-line-${mode}.png`) });
      // The line stays on one row over the box, at its width.
      const [over, box] = await Promise.all([line.boundingBox(), page.locator(".kd-composer").boundingBox()]);
      expect(over?.height).toBeLessThanOrEqual(24);
      expect(over && box && over.x >= box.x && over.x + over.width <= box.x + box.width).toBe(true);
      await page.addScriptTag({ content: axe.source });
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      const issues = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(issues.map((v) => v.id)).toEqual([]);
      await page.evaluate('say({ type: "auth", auth: "subscription" })');
      await line.waitFor({ state: "detached" });
      const typed = page.getByRole("textbox", { name: "Message Claude" });
      expect(await typed.inputValue()).toBe("And its tests");
      expect(await typed.evaluate((el) => el === document.activeElement)).toBe(true);
      await page.close();
    },
    60_000,
  );

  it.each([
    ["mocha", "dark", 1000],
    ["mocha", "dark", 700],
    ["latte", "light", 1000],
    ["latte", "light", 700],
  ] as const)(
    "lays the checks of a start that failed over the whole session view and the plan strip in %s (%s) at %ipx, the view under it taking no keys until it lifts",
    async (mode, colorScheme, width) => {
      const page = await browser.newPage({
        viewport: { width, height: 700 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, failing(data));
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      const view = page.locator("[data-session='1'] .kd-session-view");
      const card = view.locator(".kd-starting");
      await card.waitFor();
      await page.screenshot({ path: resolve(shots, `window-session-start-failed-${width}-${mode}.png`) });
      const [box, split, scrim, over] = await Promise.all([
        view.boundingBox(),
        view.locator(".kd-session-split").boundingBox(),
        view.locator(".kd-session-starting").boundingBox(),
        card.boundingBox(),
      ]);
      if (!box || !split || !scrim || !over) throw new Error("the starting session view isn't shown");
      // The chat keeps the view's whole width under the starting state, which covers it and sits in its middle.
      expect(split).toEqual(box);
      expect(scrim).toEqual(box);
      expect(Math.abs(over.x + over.width / 2 - (box.x + box.width / 2))).toBeLessThanOrEqual(1);
      expect(Math.abs(over.y + over.height / 2 - (box.y + box.height / 2))).toBeLessThanOrEqual(1);
      expect(await view.locator(".kd-session-split").evaluate((el: HTMLElement) => el.inert)).toBe(true);
      // The plan strip above the view is outside it, so it has a scrim of its own, and takes no click or focus until
      // the session is ready.
      const strip = page.getByRole("region", { name: "Plan", includeHidden: true });
      expect(await strip.evaluate((el: HTMLElement) => el.inert)).toBe(true);
      const [stripScrim, viewScrim] = await Promise.all([
        strip.evaluate((el) => getComputedStyle(el, "::after").backgroundColor),
        view.locator(".kd-session-starting").evaluate((el) => getComputedStyle(el).backgroundColor),
      ]);
      expect(stripScrim).toBe(viewScrim);
      // Once Claude Code is ready after all, the checks lift, and focus stays out of the message box.
      await page.evaluate('say({ type: "auth", auth: "subscription" })');
      await card.waitFor({ state: "detached" });
      expect(await page.evaluate("document.activeElement?.matches('main')")).toBe(true);
      expect(await strip.evaluate((el: HTMLElement) => el.inert)).toBe(false);
      await page.addScriptTag({ content: axe.source });
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      const issues = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      await page.close();
      expect(errors).toEqual([]);
      expect(issues.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    },
    60_000,
  );

  // A plan session, so the Plan pane shows beside the view, with a handoff main would write.
  const planned: BridgeData = {
    ...data,
    plans: {
      "1": {
        file: "docs/plan.md",
        path: "/Users/me/Projects/shop/web/docs/plan.md",
        title: "Checkout rewrite",
        phases: ["Map the cart", "Payment service", "Checkout UI"].map((name, i) => ({
          number: i + 1,
          name,
          done: i < 1,
        })),
        current: 2,
        handoffs: [{ number: 1, file: "/Users/me/Projects/shop/web/docs/handoffs/1-to-2.md", tokens: 318_000 }],
        error: null,
      },
    },
    handoff: {
      file: "/Users/me/Projects/shop/web/docs/handoffs/2-to-3.md",
      title: "Checkout rewrite",
      from: 2,
      to: 3,
      outline: {
        goal: "Rewrite checkout as three steps.",
        done: "Added idempotency keys to PaymentGateway.",
        decisions: [],
        didntWork: [],
        next: ["Build the Checkout UI step."],
        readFirst: ["src/payments/gateway.ts"],
        questions: [],
      },
      checks: {
        branch: "checkout/payments",
        commit: "a41c9e2",
        uncommitted: 0,
        tokens: 612_000,
        tests: { command: "npm test", result: "passed", count: 212, at: now - 60_000 },
        pull: null,
      },
    },
  };

  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "keeps the handoff sheet shut and the Plan pane under the scrim in %s (%s) while its start has failed",
    async (mode, colorScheme) => {
      const page = await browser.newPage({
        viewport: { width: 1200, height: 700 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(installBridge, failing(planned));
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      const view = page.locator("[data-session='1'] .kd-session-view");
      const card = view.locator(".kd-starting");
      await card.waitFor();
      const pane = page.locator(".kd-plan-pane");
      await pane.waitFor();
      await page.screenshot({ path: resolve(shots, `window-session-start-failed-plan-${mode}.png`) });
      // Beside the pane the view is narrower than the card's own width, so the card keeps the view's inset either side.
      const [box, over, inset] = await Promise.all([
        view.boundingBox(),
        card.boundingBox(),
        // --space-6, resolved: the card's padding is the same token.
        card.evaluate((el) => Number.parseFloat(getComputedStyle(el).paddingLeft)),
      ]);
      if (!box || !over) throw new Error("the starting session view isn't shown");
      expect(over.x - box.x).toBeCloseTo(inset, 0);
      expect(box.x + box.width - (over.x + over.width)).toBeCloseTo(inset, 0);
      // Each handoff the sheet asks main for, counted as it is asked, so a key that did nothing shows at once.
      await page.evaluate(`{
        window.handoffWrites = 0;
        const write = window.moonvane.handoff.write;
        window.moonvane.handoff.write = (id) => (window.handoffWrites++, write(id));
      }`);
      const writes = () => page.evaluate("window.handoffWrites");

      // The Plan pane sits beside the view, outside it, so it has a scrim of its own and takes no clicks.
      expect(await pane.evaluate((el: HTMLElement) => el.inert)).toBe(true);
      const [paneScrim, viewScrim] = await Promise.all([
        pane.evaluate((el) => getComputedStyle(el, "::after").backgroundColor),
        view.locator(".kd-session-starting").evaluate((el) => getComputedStyle(el).backgroundColor),
      ]);
      expect(paneScrim).toBe(viewScrim);
      // ⇧⌘H, a window key, opens no sheet before the session is ready.
      await page.keyboard.press("Meta+Shift+h");
      expect(await writes()).toBe(0);
      // Nor does Hand off in the menu of its row, the plan's, which is off.
      await page
        .getByRole("navigation", { name: "Sessions" })
        .getByRole("button", { name: /Checkout rewrite/ })
        .click({
          button: "right",
        });
      const item = page.getByRole("menuitem", { name: /^Hand off/ });
      expect(await item.getAttribute("aria-disabled")).toBe("true");
      await item.click({ force: true });
      expect(await writes()).toBe(0);
      await page.keyboard.press("Escape");
      await item.waitFor({ state: "detached" });

      // Once Claude Code is ready, the pane takes clicks again and ⇧⌘H opens the sheet.
      await page.evaluate('say({ type: "auth", auth: "subscription" })');
      await card.waitFor({ state: "detached" });
      expect(await pane.evaluate((el: HTMLElement) => el.inert)).toBe(false);
      await page.keyboard.press("Meta+Shift+h");
      await page.getByRole("dialog", { name: /Hand off/ }).waitFor();
      expect(await writes()).toBe(1);
      await page.close();
      expect(errors).toEqual([]);
    },
    60_000,
  );
});
