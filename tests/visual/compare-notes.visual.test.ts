import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { UIMessage } from "@tanstack/ai";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { cartHello } from "../../src/renderer/example/cart.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** The notes' part of `npm run compare`: a note written on a sentence of Claude's, step by step, beside the QT boards. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4420, strictPort: false },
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

const LINES = "The receipt email and the refund screen read those lines.";
const STRIPE = "Stripe amounts are untouched.";
/** The boards draw the chat alone. */
const WIDTH = 627;
const heightOf = (step: string) => (step === "select" || step === "write" ? 533 : 614);
const SAY = "Show me the refund screen before you touch the email.";

/** The turn the boards draw. */
function messages(now: number): UIMessage[] {
  const turn = { startedAt: now - 20 * 60_000, endedAt: now - 6 * 60_000, end: "done" };
  const said = (content: string) => [{ type: "text" as const, content }];
  return [
    {
      id: "fix",
      role: "user",
      parts: said("Fix it properly now. Round once, on the order, not on every line."),
      metadata: { mvTurn: turn },
    },
    {
      id: "fixed",
      role: "assistant",
      parts: said(
        `The order total is now rounded once, and the receipt lines always add up to it.

## What changed

- \`total.ts\` rounds the order’s VAT once.
- ${LINES}
- ${STRIPE}

## Check before you merge

- Refunds made before today keep their old totals.
- The nightly export still sums the lines itself, so it may show one öre more.
- I ran \`npm test\`: 212 passed.`,
      ),
    },
  ];
}

async function open(mode: "mocha" | "latte"): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: 1000, height: 700 },
    deviceScaleFactor: 2,
    colorScheme: mode === "mocha" ? "dark" : "light",
    reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  page.setDefaultTimeout(5000);
  const now = Date.now();
  await page.addInitScript(installBridge, {
    past: [],
    sessions: [{ id: "1", title: "Cart total", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now }],
    waiting: [],
    inbox: { state: "signed-out" },
    diffs: [],
    said: { "1": [{ ...cartHello(now, false), messages: messages(now) }] },
  } as unknown as BridgeData);
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+1");
  await page.getByText(STRIPE).waitFor();
  return page;
}

/** Sizes the window so that the chat in it is as large as its board; twice, since a narrow window folds its sidebar. */
async function sizeAs(page: Page, step: string) {
  for (const _ of [1, 2]) {
    const [window, chat] = [page.viewportSize(), await page.locator(".kd-column").boundingBox()];
    if (!window || !chat) throw new Error("the chat isn't drawn");
    const width = window.width + WIDTH - Math.round(chat.width);
    await page.setViewportSize({ width, height: window.height + heightOf(step) - Math.round(chat.height) });
    await page.waitForTimeout(300);
  }
}

/** Drags over a line of Claude's, from its start to its end. */
async function select(page: Page, text: string) {
  const box = await page.getByText(text).evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const { left, right, top, height } = range.getBoundingClientRect();
    return { left, right, y: top + height / 2 };
  });
  await page.mouse.move(box.left + 1, box.y);
  await page.mouse.down();
  await page.mouse.move(box.right + 4, box.y, { steps: 4 });
  await page.mouse.up();
  await page.getByRole("button", { name: /^Note ?Q$/ }).waitFor();
}

/** How far down a line stands from the answer's first. */
const topOf = (page: Page, text: string) =>
  page.getByText(text).evaluate((el) => {
    const first = el.closest(".kd-turn")?.getBoundingClientRect().top ?? 0;
    return Math.round(el.getBoundingClientRect().top - first);
  });
const marked = (page: Page) =>
  page.evaluate(() =>
    ["kd-noted", "kd-noted-held"].map((name) => [...(CSS.highlights.get(name) ?? [])].map((range) => String(range))),
  );

describe("a note on a part of the conversation, beside its boards", () => {
  for (const mode of ["mocha", "latte"] as const) {
    it(`is written over the text, attached to the message and sent, in ${mode}`, async () => {
      const page = await open(mode);
      const compare = async (step: string) => {
        const name = `QT-${step}-${mode}`;
        const build = await page.locator(".kd-column").screenshot({ path: resolve(out, "build", `${name}.png`) });
        const side = await browser.newPage();
        const board = readFileSync(resolve(boards, `${name}.png`));
        await sideBySide(side, name, board, build, resolve(out, `${name}.png`), WIDTH, heightOf(step));
        await side.close();
      };
      const box = page.getByRole("textbox", { name: "Message Claude" });
      await sizeAs(page, "select");
      const before = await topOf(page, "Refunds made before today");

      await select(page, LINES);
      await compare("select");

      await page.keyboard.press("q");
      const field = page.getByRole("textbox", { name: "Your note" });
      await expect.poll(() => field.evaluate((el) => el === document.activeElement)).toBe(true);
      await field.fill(SAY);
      expect(await marked(page)).toEqual([[], [LINES]]);
      await compare("write");

      await page.keyboard.press("Enter");
      // The number comes where the pointer rests, which isn't pointing at it.
      await page.getByRole("button", { name: "Note 1", exact: true }).waitFor();
      await page.waitForTimeout(300);
      expect(await page.getByRole("group", { name: "Note 1", exact: true }).count()).toBe(0);
      await sizeAs(page, "attached");
      await select(page, STRIPE);
      await page.keyboard.press("q");
      await field.fill("Good. Add a test for that.");
      await page.keyboard.press("Enter");
      await box.fill("Two things before you merge.");
      expect(await marked(page)).toEqual([[LINES, STRIPE], []]);
      expect(await topOf(page, "Refunds made before today")).toBe(before);
      await compare("attached");

      await page.locator(".kd-turn").getByText(LINES).hover();
      await page.getByRole("group", { name: "Note 1", exact: true }).waitFor();
      expect(await marked(page)).toEqual([[STRIPE], [LINES]]);
      await compare("mark");
      // The pointer can go from the text to the note's buttons.
      const remove = page.getByRole("button", { name: "Remove", exact: true });
      const at = await remove.boundingBox();
      if (!at) throw new Error("Remove isn't drawn");
      await page.mouse.move(at.x + 5, at.y + 5, { steps: 8 });
      await page.waitForTimeout(300);
      expect(await remove.isVisible()).toBe(true);
      await page.close();
    }, 60_000);
  }
});
