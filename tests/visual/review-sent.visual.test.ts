import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { FileDiff } from "@moonvane/core";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { cartHello } from "../../src/renderer/example/cart.js";
import { windowReady } from "./window-ready.js";

/** Sending a session's review from its Review tab, in the built page. Screenshots go to dist/screenshots. */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4178, strictPort: false },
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

const changed: FileDiff = {
  path: "src/cart.ts",
  status: "modified",
  binary: false,
  added: 1,
  removed: 1,
  blob: "b",
  hunks: [
    {
      oldStart: 12,
      oldLines: 2,
      newStart: 12,
      newLines: 2,
      section: "function total()",
      lines: [
        { kind: "context", text: "  const sum = items.reduce(add, 0);", old: 12, new: 12 },
        { kind: "del", text: "  return sum;", old: 13 },
        { kind: "add", text: "  return round(sum);", new: 13 },
      ],
    },
  ],
};

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("says what is pushed, and goes back to the message box on ⌘↵, in %s", async (mode, colorScheme) => {
  const data: BridgeData = {
    past: [],
    sessions: [
      {
        id: "1",
        title: "Round the cart's total",
        cwd: "/Users/me/shop",
        state: "running",
        startedAt: Date.now(),
        workLeft: { files: 0, commits: 0 },
      },
    ],
    waiting: [],
    inbox: { state: "signed-out" },
    diffs: [changed],
    // Claude is working, as it often is when you review.
    said: { "1": [cartHello(Date.now(), true)] },
  };
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme,
    reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await page.addInitScript(installBridge, data);
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+1");
  // The chat has loaded before Review covers it.
  await page.getByRole("textbox", { name: /^Message/ }).waitFor();
  await page.keyboard.press("Meta+Shift+r");
  await page.getByText("All of this is committed already, with nothing left to push.").waitFor();
  await page.getByRole("article", { name: "src/cart.ts" }).waitFor();
  await page.screenshot({ path: resolve(shots, `review-pushed-${mode}.png`) });
  await page.getByRole("region", { name: "Diffs" }).focus();
  await page.keyboard.press("Meta+Enter");
  const box = page.getByRole("textbox", { name: /^Message/ });
  await box.waitFor();
  await page.screenshot({ path: resolve(shots, `review-sent-${mode}.png`) });
  expect(await box.evaluate((el) => el === document.activeElement)).toBe(true);
  expect(await page.getByRole("button", { name: /^Approve/ }).isVisible()).toBe(false);
  await page.close();
});
