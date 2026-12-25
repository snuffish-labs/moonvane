import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** Needs you's part of `npm run compare`: a push and the comments on a pull request of yours, beside the NY boards. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const shots = resolve(root, "dist", "screenshots");
const out = resolve(shots, "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4425, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  mkdirSync(resolve(out, "build"), { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

const now = Date.now();
const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const review = { cwd: "/Users/me/pull-clones/shop/web", state: "running" as const, startedAt: now };
const comment = { organization: "shop", repositoryId: "r1", pull: 1507, title: "Show why a refund failed", comment: 1 };
const table = "src/refunds/RefundTable.tsx";
/** What waits on the boards. */
const data: BridgeData = {
  ...{ past: [], decisions: "[]", diffs: [], inbox: { state: "signed-out" } },
  sessions: [
    {
      ...{ id: "1", ...review, title: "!1482 Retry failed card payments" },
      push: { iteration: 3, answered: 2, threads: 4, by: "Anna L.", at: ago(12) },
    },
    {
      ...{ id: "2", ...review, title: "!1490 Group the notification settings" },
      push: { iteration: 2, answered: null, threads: 0, by: null, at: ago(20) },
    },
  ],
  waiting: [
    {
      ...{ sessionId: "1", since: now - 60_000 },
      card: { id: "a1", kind: "approval", tool: "Bash", detail: "npm test", rule: null },
    },
  ],
  comments: [
    {
      ...{ ...comment, thread: 4, author: "Jonas B.", path: table, line: 48, published: ago(5) },
      text: "Can this say which provider refused it? Support asks for that every time.",
    },
    {
      ...{ ...comment, thread: 5, author: "Jonas B.", path: table, line: 72, published: ago(5) },
      text: "This column is cut off when the window is 1280 wide.",
    },
    {
      ...{ ...comment, thread: 6, author: "Mira K.", path: "src/refunds/refund-reasons.ts", line: 12 },
      ...{ text: "Is “unknown” right when the provider gives no code?", published: ago(3) },
    },
  ],
};

/** The boards draw Needs you's column alone. Its chips stand here on them, and lower in the window, under Undo's line. */
const WIDTH = 760;
const CHIPS = { x: 32, y: 68 };
const CARDS = [
  { shot: "push", height: 495, under: "Your reviews", says: "Push 3 answers 2 of 4 threads" },
  { shot: "push-old", height: null, under: "Your reviews", says: "Push 2 came, and Claude couldn't read it" },
  { shot: "comments", height: 576, under: "Your pull requests", says: "3 new comments from Jonas B. and Mira K." },
];

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)(
  "opens a push, and the comments on a pull request as one, beside their boards (%s)",
  async (mode, scheme) => {
    const window = await browser.newPage({
      ...{ colorScheme: scheme, reducedMotion: "reduce", viewport: { width: 1440, height: 900 } },
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await window.addInitScript(installBridge, withEntries(data));
    await window.goto(url);
    await windowReady(window);
    await window.keyboard.press("Meta+0");
    await window.addScriptTag({ content: axe.source });
    for (const { shot, height, under, says } of CARDS) {
      await window.keyboard.press("Meta+j");
      await window.getByRole("region", { name: under }).getByRole("heading", { name: says }).waitFor();
      for (const width of [900, 1440]) {
        await window.setViewportSize({ width, height: 900 });
        await window.screenshot({ path: resolve(shots, `needs-you-${shot}-${width}-${mode}.png`) });
      }
      if (height !== null) {
        const name = `NY-${shot}-${mode}`;
        const chips = await window.getByRole("radiogroup", { name: "Show" }).boundingBox();
        if (!chips) throw new Error("Needs you has no chips");
        const clip = { x: chips.x - CHIPS.x, y: chips.y - CHIPS.y, width: WIDTH, height };
        const build = await window.screenshot({ path: resolve(out, "build", `${name}.png`), clip });
        const side = await browser.newPage();
        const board = readFileSync(resolve(boards, `${name}.png`));
        await sideBySide(side, name, board, build, resolve(out, `${name}.png`), WIDTH, height);
        await side.close();
      }
      const results = (await window.evaluate("axe.run(document)")) as axe.AxeResults;
      expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
    }
    await window.close();
  },
);

it("keeps an entry's own words and its age in sight beside a long title", async () => {
  const window = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const title = "Show why a refund failed, for each of the payment providers the shop uses today and in the export";
  await window.addInitScript(
    installBridge,
    withEntries({ ...data, comments: data.comments?.map((c) => ({ ...c, title })) ?? [] }),
  );
  await window.goto(url);
  await windowReady(window);
  await window.keyboard.press("Control+0");
  const row = window.getByRole("region", { name: "Your pull requests" }).getByRole("button");
  await row.waitFor();
  await window.screenshot({ path: resolve(shots, "needs-you-long-title.png") });
  const { text, cut, about, height, others } = await row.evaluate((el) => {
    const words = el.querySelector(".kd-needs-row-text");
    const at = el.querySelector(".kd-needs-row-about");
    const push = document.querySelector(".kd-needs-pulls .kd-needs-row");
    return {
      text: words?.textContent,
      cut: (words?.scrollWidth ?? 1) > (words?.clientWidth ?? 0),
      about: (at?.scrollWidth ?? 1) > (at?.clientWidth ?? 0),
      height: el.getBoundingClientRect().height,
      others: push?.getBoundingClientRect().height,
    };
  });
  expect({ text, cut, about }).toEqual({ text: "3 new from Jonas B. and Mira K.", cut: false, about: false });
  expect(height).toBe(others);
  await window.close();
});
