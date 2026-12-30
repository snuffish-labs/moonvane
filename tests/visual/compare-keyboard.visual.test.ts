import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { brokenLabels } from "./labels.js";
import { settingsStubFor, showSettings } from "./settings-bridge.js";
import { sideBySide } from "./side-by-side.js";

/** The Settings › Keyboard part of `npm run compare`: its rows and what a row that changes says, beside the KB boards. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4430, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = local;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  mkdirSync(resolve(out, "build"), { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

const group = (page: Page, name: string) =>
  page.getByRole("group", { name: "Keyboard" }).getByRole("button", { name, exact: true }).click();
const box = (page: Page, name: string) => page.locator(".kd-key-row", { hasText: name }).locator(".kd-key");

const BOARDS = [
  { board: "KB-keys", section: "Keyboard", open: (p: Page) => group(p, "Session") },
  {
    board: "KB-listening",
    section: "Keyboard",
    open: async (p: Page) => {
      await group(p, "Session");
      await box(p, "Mark the session done").click();
    },
  },
  {
    board: "KB-taken",
    section: "Keyboard",
    open: async (p: Page) => {
      await group(p, "Session");
      await box(p, "Show the subagents").click();
      await p.keyboard.press("Meta+j");
    },
  },
  {
    board: "KB-vim",
    section: "Vim",
    open: (p: Page) => p.getByText("h and l between panes").scrollIntoViewIfNeeded(),
  },
];

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("Settings › Keyboard beside its boards in %s", (mode, colorScheme) => {
  const settings = async (section: string, width = 1120) => {
    const page = await browser.newPage({
      viewport: { width, height: 800 },
      colorScheme,
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await showSettings(page, url, section, [settingsStubFor({ "session.rename": "F2" })]);
    return page;
  };

  it.each(BOARDS)("writes $board beside its board", async ({ board, section, open }) => {
    const page = await settings(section);
    await open(page);
    await page.mouse.move(0, 0);
    expect(await brokenLabels(page)).toEqual([]);
    await page.addScriptTag({ content: axe.source });
    const { violations } = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
    expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
    const build = await page.screenshot({ path: resolve(out, "build", `${board}-${mode}.png`) });
    const render = readFileSync(resolve(boards, `${board}-${mode}.png`));
    await sideBySide(page, `${board} · ${mode}`, render, build, resolve(out, `${board}-${mode}.png`), 1120, 800);
    await page.close();
  });

  it("reads as well on a row under the pointer", async () => {
    const page = await settings("Keyboard");
    await group(page, "Session");
    await page.locator(".kd-key-row", { hasText: "Rename the session" }).hover();
    await page.addScriptTag({ content: axe.source });
    const { violations } = (await page.evaluate("axe.run('.kd-key-row:hover')")) as axe.AxeResults;
    expect(violations.map((v) => v.id)).toEqual([]);
    await page.close();
  });

  it("keeps every name and key inside the narrowest window", async () => {
    const page = await settings("Keyboard", 720);
    expect(await brokenLabels(page)).toEqual([]);
    const wide = await page.locator(".kd-settings-main").evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(wide, "scrolls sideways").toBe(0);
    await page.screenshot({ path: resolve(out, "build", `KB-narrow-${mode}.png`) });
    await page.close();
  });
});
