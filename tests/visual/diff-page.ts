import { resolve } from "node:path";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll } from "vitest";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { allocator, DRAFT, PATH } from "../../src/renderer/example/diff-data.js";
import { FOCUS_RULE, installAtTop } from "./top-bridge.js";
import { windowReady } from "./window-ready.js";

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
const WINDOWS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";

/** The built app, for a test file's own port: a page of it over `data`, in a mode and as an OS has it. */
export function builtPages(port: number) {
  let server: Awaited<ReturnType<typeof preview>>;
  let browser: Browser;
  let url: string;
  beforeAll(async () => {
    server = await preview({
      configFile: resolve(import.meta.dirname, "..", "..", "vite.renderer.config.ts"),
      preview: { port, strictPort: false },
    });
    const local = server.resolvedUrls?.local[0];
    if (!local) throw new Error("vite preview printed no local URL");
    url = new URL("index.html", local).href;
    browser = await chromium.launch({
      args: [FOCUS_RULE],
      ...(process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }),
    });
  }, 60_000);
  afterAll(async () => {
    await browser?.close();
    await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
  });

  return async (mode: "mocha" | "latte", os: "mac" | "windows", data: BridgeData): Promise<Page> => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      colorScheme: mode === "mocha" ? "dark" : "light",
      reducedMotion: "reduce",
      permissions: ["clipboard-read", "clipboard-write"],
      userAgent: os === "mac" ? MAC : WINDOWS,
    });
    const page = await context.newPage();
    await installAtTop(page, data);
    await page.goto(url);
    await windowReady(page);
    return page;
  };
}

/** The built app with the DX boards' review open, for a test file's own port. */
export function diffPages(port: number) {
  const open = builtPages(port);
  /** Opens the review as the board has it: one draft of yours on line 37, one suggestion of Claude's on line 41. */
  return async (
    mode: "mocha" | "latte",
    os: "mac" | "windows" = "mac",
    data: BridgeData = allocator,
  ): Promise<{ page: Page; article: Locator }> => {
    const page = await open(mode, os, data);
    await page.keyboard.press(os === "mac" ? "Meta+Shift+p" : "Control+Shift+p");
    await page.getByRole("button", { name: "Start review" }).click();
    await page.getByRole("tab", { name: /^Files/ }).click();
    const article = page.getByRole("article", { name: PATH });
    await article.locator(".kd-code").first().waitFor();
    await commentOn(article, 37);
    await page.keyboard.type(DRAFT);
    await article.getByRole("button", { name: /Add to my review/ }).click();
    await article.getByText(DRAFT).waitFor();
    return { page, article };
  };
}

/** A line of the diff by a part of its code, and by what happened to it when both sides hold that part. */
export const lineWith = (article: Locator, text: string, kind?: "add" | "del" | "ctx") =>
  article.locator(".kd-review-row", {
    hasText: text,
    has: article.page().locator(`.kd-diff-line${kind ? `[data-kind="${kind}"]` : ""}`),
  });

/** Presses a line's + in the unified view, which is drawn at the line's left edge. */
export const commentOn = (article: Locator, line: number, side: "old" | "new" = "new") =>
  article.locator(`.kd-review-row[data-side="${side}"][data-at="${line}"]`).click({ position: { x: 8, y: 10 } });

/** Puts the cursor on a line, before the first character of its code, with a click there. */
export const cursorOn = (article: Locator, line: number, side: "old" | "new" = "new") =>
  article
    .locator(`.kd-review-row[data-side="${side}"][data-at="${line}"] .kd-diff-code`)
    .click({ position: { x: 1, y: 10 } });

/** Where the status bar says the cursor is, or null while it isn't in code. */
export const cursorPlace = (page: Page) =>
  page.evaluate(() => document.querySelector(".kd-window-cursor")?.textContent ?? null);

/** Where `text` starts, ends and has its middle in a line's code, brought into sight first. */
export async function placeOf(line: Locator, text: string) {
  await line.first().scrollIntoViewIfNeeded();
  return line.first().evaluate((row, wanted) => {
    const nodes = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
      const from = node.textContent?.indexOf(wanted) ?? -1;
      if (from < 0) continue;
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, from + wanted.length);
      const { left, right, top, height } = range.getBoundingClientRect();
      return { left, right, top, x: (left + right) / 2, y: top + height / 2 };
    }
    throw new Error(`${wanted} isn't one token of the line`);
  }, text);
}

/** Drags from one place to another with the mouse, then takes it off the code. */
export async function dragOver(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await page.mouse.up();
  await page.mouse.move(5, 5);
}

/** What a named highlight marks now, range by range. */
export const highlighted = (page: Page, name: string) =>
  page.evaluate((n) => {
    // A static range doesn't say its own text.
    const textOf = (r: AbstractRange) => {
      const range = document.createRange();
      range.setStart(r.startContainer, r.startOffset);
      range.setEnd(r.endContainer, r.endOffset);
      return range.toString();
    };
    return [...(CSS.highlights.get(n) ?? [])].map(textOf);
  }, name);

/** The colour of the pixel at a place in the window, as the eye gets it: grounds, bands and marks drawn over each other. */
export async function pixel(page: Page, at: { x: number; y: number }): Promise<string> {
  const shot = await page.screenshot({ clip: { x: Math.floor(at.x), y: Math.floor(at.y), width: 1, height: 1 } });
  return page.evaluate(async (png) => {
    const image = new Image();
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = new OffscreenCanvas(1, 1).getContext("2d");
    canvas?.drawImage(image, 0, 0);
    return `#${[...(canvas?.getImageData(0, 0, 1, 1).data ?? [])]
      .slice(0, 3)
      .map((v) => v.toString(16).padStart(2, "0"))
      .join("")}`;
  }, shot.toString("base64"));
}
