import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PastSession } from "../../src/ipc.js";
import type { PastAsk } from "../../src/needs-you-history.js";
import { type BridgeData, installBridge } from "./bridge.js";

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

const now = Date.now();
const past: PastSession[] = [
  {
    sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21",
    title: "Fix the Safari export button",
    cwd: "/Users/me/Projects/shop",
    lastModified: now - 2 * 3_600_000,
    gitBranch: "main",
    screens: 0,
    decisions: 0,
  },
  {
    sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a22",
    title: "Tidy the dotfiles",
    cwd: "/Users/me/dotfiles",
    lastModified: now - 30 * 3_600_000,
    gitBranch: null,
    screens: 0,
    decisions: 0,
  },
];

/** Each view, opened from the home screen with its keys, and what shows once it is open. */
const VIEWS: { name: string; keys: string[]; open: (page: Page) => Promise<void> }[] = [
  { name: "home", keys: [], open: (p) => p.getByText("What should Claude work on?").waitFor() },
  { name: "needs-you", keys: ["Meta+0"], open: (p) => p.getByRole("heading", { name: "Needs you" }).waitFor() },
  {
    name: "pull-requests",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByRole("heading", { name: "Pull requests" }).waitFor(),
  },
  { name: "history", keys: ["Meta+y"], open: (p) => p.getByRole("heading", { name: "History" }).waitFor() },
  { name: "palette", keys: ["Meta+k"], open: (p) => p.getByRole("dialog").waitFor() },
  // Home puts focus in its message box, where ? is typed: Esc leaves the box first (decision 0016).
  { name: "shortcuts", keys: ["Escape", "?"], open: (p) => p.getByRole("dialog").waitFor() },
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

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4175, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

describe.each([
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
    const data: BridgeData = { past, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] };
    await page.addInitScript(installBridge, data);
    const issues: string[] = [];
    for (const view of VIEWS) {
      await page.goto(url);
      await page.evaluate("document.fonts.ready");
      for (const key of view.keys) await page.keyboard.press(key);
      await view.open(page);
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
  }, 90_000);
});

describe("home's folder list", () => {
  it("keeps each folder on one line, as wide as the composer, with the full path on hover", async () => {
    const clone =
      "/Users/me/Library/Application Support/Klådler/pull-clones/grutbildning/2c3e59ac-af1b-44a8-9e78-5715c2df44a6-pr-19574";
    const folders: PastSession[] = [
      {
        sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a20",
        title: "Review PR 19574",
        cwd: clone,
        lastModified: now - 3_600_000,
        gitBranch: null,
        screens: 0,
        decisions: 0,
      },
      ...past,
    ];
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const data: BridgeData = { past: folders, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    const list = page.getByRole("region", { name: "Folders from your Claude Code history" });
    const rows = list.getByRole("button", { name: /Start here/ });
    await rows.first().waitFor();
    const line = await rows.nth(1).evaluate((row) => row.getBoundingClientRect().height);
    for (const row of await rows.all()) {
      // A row is as tall as one line, and nothing in it spills over its edges or into the next row.
      expect(await row.evaluate((r) => r.getBoundingClientRect().height)).toBe(line);
      const spills = await row.evaluate(
        (r) =>
          [...r.querySelectorAll("span")].filter((s) => {
            const box = s.getBoundingClientRect();
            const edge = r.getBoundingClientRect();
            return box.height > edge.height || box.left < edge.left || box.right > edge.right;
          }).length,
      );
      expect(spills).toBe(0);
    }
    expect(await rows.first().getAttribute("title")).toBe(clone);
    const start = await rows
      .first()
      .getByText("Start here")
      .evaluate((s) => s.getBoundingClientRect().height);
    expect(start).toBeLessThan(line);
    const edges = (el: Element) => [el.getBoundingClientRect().left, el.getBoundingClientRect().right];
    const composer = await page
      .getByRole("textbox", { name: "What should Claude work on?" })
      .locator("..")
      .evaluate(edges);
    expect(await list.evaluate(edges)).toEqual(composer);
    await page.close();
  }, 30_000);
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
      const data: BridgeData = { past, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [], earlier };
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await page.evaluate("document.fonts.ready");
      await page.keyboard.press("Meta+0");
      const list = page.getByRole("region", { name: "Earlier" });
      await list.waitFor();
      expect(await list.getByRole("button").count()).toBe(5);
      await page.screenshot({ path: resolve(shots, `window-needs-you-earlier-${mode}.png`) });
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
