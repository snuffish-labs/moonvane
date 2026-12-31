import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { PullThread } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import type { Browser, Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { chapteredPull, pullDiffs } from "../../src/renderer/example/pull-review-data.js";
import { launch } from "./pages.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";
import { zenFiles } from "./zen-files.js";

/** Zen mode's part of `npm run compare`: a chapter's first change and the next one, beside ZM-first and ZM-change, and the end beside ZM-end; and a session's Review beside ZS-change, ZS-comment and ZS-end. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4460, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await launch();
  mkdirSync(resolve(out, "build"), { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

const thread: PullThread = {
  ...{ id: 7, status: "active", path: "src/payments/PaymentRetryWorker.ts", line: 41, removed: false, iteration: null },
  comments: [
    {
      ...{ id: 1, author: "Jonas B.", text: "Nit: name it enqueueRetry so it reads as a side effect." },
      published: new Date(Date.now() - 40 * 60_000).toISOString(),
    },
  ],
};

const files: FileDiff[] = [...zenFiles, ...pullDiffs.filter((f) => f.path === "package-lock.json")];

async function openWindow(mode: "mocha" | "latte", data: BridgeData): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: mode === "mocha" ? "dark" : "light",
    reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  page.setDefaultTimeout(5000);
  await page.addInitScript(installBridge, data);
  await page.goto(url);
  await windowReady(page);
  return page;
}

/** The review of the V-PR example in zen mode. */
async function openZen(mode: "mocha" | "latte", files: FileDiff[]): Promise<Page> {
  const page = await openWindow(mode, {
    ...{ past: [], sessions: [], waiting: [], diffs: [], threads: [thread] },
    pullDiffs: files,
    inbox: { state: "synced", at: new Date().toISOString(), pulls: [chapteredPull], failures: [], error: null },
  });
  await page.keyboard.press("Meta+Shift+p");
  await page
    .getByRole("button", { name: /^Start review/ })
    .first()
    .click();
  await page.keyboard.press("Shift+Z");
  return page;
}

/** Shoots the window beside its board. */
async function beside(page: Page, board: string, mode: string) {
  const build = await page.screenshot({ path: resolve(out, "build", `${board}-${mode}.png`) });
  const sheet = await browser.newPage();
  const drawn = readFileSync(resolve(boards, `${board}-${mode}.png`));
  await sideBySide(sheet, `${board} · ${mode}`, drawn, build, resolve(out, `${board}-${mode}.png`));
  await sheet.close();
}

it.each(["mocha", "latte"] as const)("shows one change at a time, in %s", async (mode) => {
  const page = await openZen(mode, files);
  for (const [board, where] of [
    ["ZM-first", "change 1 of 6"],
    ["ZM-change", "change 2 of 6"],
  ] as const) {
    await page.getByText(where).waitFor();
    await page.locator(".kd-review-file:visible .kd-code").first().waitFor();
    // One change fits the window whole, in a column that isn't as wide as it.
    const pane = page.locator(".kd-review-diffs");
    expect(await pane.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
    expect((await page.locator(".kd-review-file:visible").boundingBox())?.width).toBe(872);
    await beside(page, board, mode);
    await page.keyboard.press("j");
  }
  await page.close();
});

it.each(["mocha", "latte"] as const)("ends with every change and what waits, in %s", async (mode) => {
  const page = await openZen(mode, files);
  // As the board has it: one suggestion discarded, one added, a comment of yours, and one suggestion left.
  await page.keyboard.press("x");
  await page.keyboard.press("j");
  await page.keyboard.press("a");
  await page.keyboard.press("j");
  await page.keyboard.press("j");
  await page.getByText("change 4 of 6").waitFor();
  await page.keyboard.press("c");
  await page.keyboard.type("Could this wait for the queue?");
  await page.keyboard.press("Meta+Enter");
  for (let i = 0; i < 3; i++) await page.keyboard.press("j");
  await page.getByRole("heading", { name: "You have read all 6 changes" }).waitFor();
  await beside(page, "ZM-end", mode);
  await page.close();
});

it("keeps the bars of very many changes in the window, and Comment beside what is selected", async () => {
  const [first, ...rest] = zenFiles;
  if (!first) throw new Error("No file to repeat");
  const many = Array.from({ length: 400 }, (_, i) => ({ ...first, path: `src/many/${i}.ts`, blob: `m-${i}` }));
  const page = await openZen("mocha", [first, ...rest, ...many]);
  const map = page.locator(".kd-zen-map");
  expect(await map.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  expect((await map.locator('[data-state="on"]').boundingBox())?.width).toBeGreaterThanOrEqual(4);
  await page
    .locator(".kd-review-file:visible .kd-diff-code")
    .nth(3)
    .dblclick({ position: { x: 20, y: 8 } });
  const buttons = page.locator(".kd-review-selection");
  await expect.poll(async () => (await buttons.boundingBox())?.width ?? 0).toBeGreaterThan(20);
  expect((await buttons.boundingBox())?.width).toBeLessThan(400);
  await page.close();
});

/** A session's Review of the same files, on Whole session, in zen mode. */
async function openSession(mode: "mocha" | "latte", diffs: FileDiff[]): Promise<Page> {
  const page = await openWindow(mode, {
    ...{ past: [], waiting: [], inbox: { state: "signed-out" }, diffs },
    sessions: [
      {
        ...{ id: "1", title: "Retry failed card payments", cwd: "/Users/me/work/checkout" },
        ...{ state: "running", startedAt: Date.now() - 3_600_000 },
      },
    ],
  });
  await page.keyboard.press("Meta+1");
  await page.keyboard.press("Meta+Shift+r");
  await page.getByRole("button", { name: "Whole session" }).click();
  await page.locator(".kd-review-file .kd-code").first().waitFor();
  await page.keyboard.press("Shift+Z");
  return page;
}

it.each(["mocha", "latte"] as const)("reads a session's changes one at a time, in %s", async (mode) => {
  const page = await openSession(mode, files);
  await page.getByText("change 1 of 6").waitFor();
  await page.keyboard.press("j");
  await page.getByText("change 2 of 6").waitFor();
  await page.locator(".kd-review-file:visible .kd-code").first().waitFor();
  expect(
    await page.locator(".kd-review-diffs").evaluate((el) => el.scrollHeight - el.clientHeight),
    "one change fits the window whole",
  ).toBe(0);
  // The review's keys share the window's last row with the mode chip, and stand beside it.
  const [chip, keys] = await Promise.all(
    [".kd-mode", ".kd-keys-bar-hints"].map((part) => page.locator(part).boundingBox()),
  );
  expect(keys?.x).toBeGreaterThan((chip?.x ?? 0) + (chip?.width ?? 0));
  await beside(page, "ZS-change", mode);
  await page.keyboard.press("j");
  await page
    .locator('.kd-review-file:visible [data-side="new"][data-at="58"] .kd-diff-code')
    .click({ position: { x: 20, y: 8 } });
  await page.keyboard.press("c");
  await page.keyboard.type("Don't log the card's BIN. The order's id is enough.");
  await page.keyboard.press("Meta+Enter");
  await page.getByText("Draft, only you see it").waitFor();
  await page.mouse.move(0, 0);
  await beside(page, "ZS-comment", mode);
  for (let i = 0; i < 4; i++) await page.keyboard.press("j");
  await page.getByRole("heading", { name: "You have read all 6 changes" }).waitFor();
  await beside(page, "ZS-end", mode);
  await page.close();
});

it("keeps the bars of a session's 82 files on one row, and names the file you are in", async () => {
  const [first] = zenFiles;
  if (!first) throw new Error("No file to repeat");
  const many = Array.from({ length: 82 }, (_, i) => ({ ...first, path: `src/many/${i + 10}.ts`, blob: `m-${i}` }));
  const page = await openSession("mocha", many);
  await page.keyboard.press("j");
  await page.getByText("change 2 of 164").waitFor();
  const map = page.locator(".kd-zen-map");
  expect(await map.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  expect((await map.boundingBox())?.height).toBeLessThan(60);
  expect(await map.locator(".kd-zen-part-name").allTextContents()).toEqual(["10.ts"]);
  await page.screenshot({ path: resolve(out, "build", "ZS-many-mocha.png") });
  await page.close();
});
