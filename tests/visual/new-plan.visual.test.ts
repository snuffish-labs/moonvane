import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { emailHello } from "../../src/renderer/example/cart.js";
import { windowReady } from "./window-ready.js";

/**
 * The New plan sheet opened from a session, with a goal longer than its side column: nothing runs over the footer, and
 * what is under the goal can be scrolled to. Screenshots go to dist/screenshots.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4189, strictPort: false },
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

const now = Date.now();
const data: BridgeData = {
  ...{ past: [], decisions: "[]", waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  sessions: [{ id: "1", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now, title: "Order email total" }],
  said: { "1": [emailHello(now, false)] },
};
const GOAL = Array.from({ length: 30 }, (_, i) => `${i + 1}. Something the checkout should do when it is done`).join(
  "\n",
);

const SIZES = [
  { width: 1440, height: 900 },
  { width: 900, height: 600 },
];
const THEMES = [
  { mode: "mocha", colorScheme: "dark" },
  { mode: "latte", colorScheme: "light" },
] as const;

it.each(
  SIZES.flatMap((size) =>
    ["This session", "A new session"].flatMap((where) => THEMES.map((theme) => ({ ...size, where, ...theme }))),
  ),
)(
  "keeps the side over the footer at $width×$height, in $where, $mode",
  async (view) => {
    const { width, height, where, mode, colorScheme } = view;
    const page = await browser.newPage({
      ...{ viewport: { width, height }, colorScheme, reducedMotion: "reduce" },
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    await page.getByRole("button", { name: /Model, effort and mode/ }).click();
    await page.getByRole("button", { name: "Run as phases…" }).click();
    await page.getByRole("button", { name: /^New plan/ }).click();
    await page.getByRole("textbox", { name: "What should be done at the end?" }).fill(GOAL);
    await page.getByRole("button", { name: "Write it myself" }).click();
    await page.getByText(where, { exact: true }).click();
    const slug = `new-plan-long-goal-${width}-${where === "This session" ? "here" : "new"}-${mode}`;
    await page.screenshot({ path: resolve(shots, `${slug}.png`) });

    const side = page.getByRole("complementary", { name: "How the plan runs" });
    const foot = await page.locator(".kd-handoff-foot").boundingBox();
    if (!foot) throw new Error("The sheet has no footer");
    // What is painted: a box that scrolls cuts off what is past its edge.
    const painted = () =>
      side.evaluate((e) =>
        getComputedStyle(e).overflowY === "visible"
          ? Math.max(...[...e.children].map((c) => c.getBoundingClientRect().bottom))
          : e.getBoundingClientRect().bottom,
      );
    expect(await painted()).toBeLessThanOrEqual(foot.y);
    // Where you pick is on the sheet as it opens in a window of the usual size.
    const place = page.getByRole("radiogroup", { name: "Run in" });
    if (height === 900) {
      const box = await place.boundingBox();
      expect((box?.y ?? height) + (box?.height ?? 0)).toBeLessThanOrEqual(foot.y);
    }
    const last = side.getByText(/^Claude writes a handoff/);
    await last.scrollIntoViewIfNeeded();
    const end = await last.boundingBox();
    expect((end?.y ?? height) + (end?.height ?? 0)).toBeLessThanOrEqual(foot.y);
    await page.close();
    expect(errors).toEqual([]);
  },
  60_000,
);
