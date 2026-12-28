import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import type { MoonVaneBridge } from "../../src/shared/ipc.js";
import { after, drafts, EMPTY, LOGS, pull, pushed, pushes } from "../helpers/followed-drafts.js";
import { brokenLabels } from "./labels.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** The drafts' part of `npm run compare`: where they stand after a push, with one being edited, beside PD-pushed. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4450, strictPort: false },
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

it.each(["mocha", "latte"] as const)(
  "shows your drafts after a push as PD-pushed does, in %s",
  async (mode) => {
    const page = await browser.newPage({
      ...{ viewport: { width: 1440, height: 1080 }, locale: "en-GB", reducedMotion: "reduce" },
      colorScheme: mode === "mocha" ? "dark" : "light",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    page.setDefaultTimeout(10_000);
    const at = new Date(Date.now() - 60_000).toISOString();
    const data: BridgeData = {
      ...{ past: [], sessions: [], waiting: [], diffs: [], pullDiffs: [after], iterations: pushes },
      inbox: { state: "synced", at, pulls: [pull], failures: [], error: null },
    };
    await page.addInitScript(installBridge, data);
    await page.addInitScript(
      ({ key, drafts, pushed, after }) => {
        localStorage.setItem("moonvane.size.sidebar", "240");
        localStorage.setItem("kladler.pullDrafts", JSON.stringify({ [key]: drafts }));
        const { pulls } = (window as unknown as { moonvane: MoonVaneBridge }).moonvane;
        pulls.diff = async (_, range) => [range ? pushed : after];
      },
      { key: `${pull.organization}/${pull.repositoryId}/${pull.id}`, drafts, pushed, after },
    );
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+Shift+p");
    await page
      .getByRole("button", { name: /^Start review/ })
      .first()
      .click();
    await page.getByRole("tab", { name: /^Files/ }).click();
    await page.getByRole("article").filter({ hasText: LOGS }).filter({ hasText: "was line 10" }).first().waitFor();
    const card = page.locator(".kd-review-draft").filter({ hasText: EMPTY });
    await card.getByRole("button", { name: "Edit" }).click();
    await page.keyboard.type(" Then the total is 0 and we charge nothing.");
    await page.mouse.move(0, 0);
    await page.locator(".kd-review-diffs").evaluate((el) => el.scrollTo(0, 0));
    expect(await brokenLabels(page)).toEqual([]);
    const build = await page.screenshot({ path: resolve(out, "build", `PD-pushed-${mode}.png`) });
    await page.addScriptTag({ content: axe.source });
    const { violations } = (await page.evaluate("axe.run('.kd-pull-review')")) as axe.AxeResults;
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
    const board = readFileSync(resolve(boards, `PD-pushed-${mode}.png`));
    await sideBySide(page, `PD-pushed · ${mode}`, board, build, resolve(out, `PD-pushed-${mode}.png`), 1440, 1080);
    await page.close();
  },
  60_000,
);
