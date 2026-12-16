import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { KladlerBridge, PastSession } from "../../src/ipc.js";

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

/** Runs in the page, so it names nothing outside itself; the type keeps it in step with the real bridge. */
function installBridge(past: PastSession[]): void {
  const off = () => () => {};
  const refused = () => Promise.reject(new Error("The visual check's bridge doesn't do this"));
  const bridge: KladlerBridge = {
    connect: () => {},
    sessions: (fn) => {
      fn([]);
      return () => {};
    },
    start: refused,
    toggleTheme: refused,
    pathOf: () => "",
    stop: refused,
    restart: refused,
    rename: refused,
    archive: refused,
    pickFolder: async () => null,
    recentFolders: async () =>
      past.map((s) => ({ path: s.cwd, name: s.cwd.split("/").at(-1) ?? s.cwd, lastUsed: s.lastModified, sessions: 1 })),
    openSettings: async () => {},
    claudeDefaultMode: async () => null,
    needsYou: {
      onQueue: (fn) => {
        fn([], []);
        return () => {};
      },
      answer: async () => false,
      hold: async () => false,
      undo: async () => false,
      onJump: off,
      open: async () => {},
      next: async () => null,
    },
    history: {
      list: async () => past,
      screens: async () => [],
      decisions: async () => [],
      search: async () => [],
      archived: async () => [],
      archive: async () => [],
      preview: async () => ({ first: "The export button does nothing on Safari. Can you look?", recent: [] }),
      reopen: refused,
      continueFrom: refused,
    },
    review: { diff: async () => [], reviewed: async () => {}, lines: async () => [], revert: refused },
    spendByDay: async () => [],
    onUsageWarning: (fn) => {
      fn(80);
      return () => {};
    },
    settings: {
      onChange: off,
      onFind: off,
      set: refused,
      about: refused,
      removeRule: refused,
      forgetFolder: refused,
      revealLogs: refused,
      copyDiagnostics: refused,
      projects: async () => [],
      setProject: refused,
      devOps: { account: refused, signIn: refused, signOut: refused },
    },
    pulls: {
      onChange: (fn) => {
        fn({ state: "signed-out" });
        return () => {};
      },
      diff: refused,
      lines: refused,
      threads: refused,
      post: refused,
    },
  };
  Object.assign(globalThis, { kladler: bridge });
}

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

/** Each view, opened from the home screen with its key, and what shows once it is open. */
const VIEWS: { name: string; key: string | null; open: (page: Page) => Promise<void> }[] = [
  { name: "home", key: null, open: (p) => p.getByText("What should Claude work on?").waitFor() },
  { name: "needs-you", key: "Meta+0", open: (p) => p.getByRole("heading", { name: "Needs you" }).waitFor() },
  {
    name: "pull-requests",
    key: "Meta+Shift+p",
    open: (p) => p.getByRole("heading", { name: "Pull requests" }).waitFor(),
  },
  { name: "history", key: "Meta+y", open: (p) => p.getByRole("heading", { name: "History" }).waitFor() },
  { name: "palette", key: "Meta+k", open: (p) => p.getByRole("dialog").waitFor() },
  { name: "shortcuts", key: "?", open: (p) => p.getByRole("dialog").waitFor() },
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
    await page.addInitScript(installBridge, past);
    const issues: string[] = [];
    for (const view of VIEWS) {
      await page.goto(url);
      await page.evaluate("document.fonts.ready");
      if (view.key) await page.keyboard.press(view.key);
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
