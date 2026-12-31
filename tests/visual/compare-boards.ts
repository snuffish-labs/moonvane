import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Browser, Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { clockAt, REOPENED_AT } from "../../src/renderer/example/coordinator-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { brokenLabels } from "./labels.js";
import { launch } from "./pages.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/**
 * `npm run compare` (plan MM7, decision 0013), the part several files share: opens the built main window with each
 * board's example data, shoots it at 1440×900 in Mocha and Latte, and writes it beside the board's render
 * (docs/design/boards) to dist/screenshots/compare, which CI uploads with each PR. It checks only that the views open
 * without a page error: how close they come to the board is for the PR's author and reviewer to judge.
 */
const root = resolve(import.meta.dirname, "..", "..");
export const boards = resolve(root, "docs", "design", "boards");
export const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
/** `builtWindow` sets these two before a file's first test, so only a test can read them. */
export let browser: Browser;
export let url: string;

/** Serves the built main window to a test file's tests, on a port of its own. */
export function builtWindow(port: number) {
  beforeAll(async () => {
    server = await preview({
      configFile: resolve(root, "vite.renderer.config.ts"),
      preview: { port, strictPort: false },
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
}

type Mode = "mocha" | "latte";

/** A board, the keys that open its view in the main window, and the data it is drawn with. */
export interface Board {
  board: string;
  keys: string[];
  open: (page: Page) => Promise<void>;
  data: BridgeData;
}

/** When the window opened on the boards drawn a while after 08:41. */
const OPENED_AT: Record<string, number> = {
  ...{ "CO-card": clockAt(9, 15), "CO-needs-card": clockAt(9, 15), "CO-stopped": clockAt(12, 56) },
  ...{ "CO-session-asked": clockAt(12, 35), "CO-session-asks": clockAt(12, 35), "CO-session-done": clockAt(14, 0) },
  ...{ "CO-session-report": clockAt(14, 0) },
  ...{ "CO-passes-on": clockAt(12, 35), "CO-rule-draft": clockAt(12, 35), "CO-needs-asked": clockAt(12, 35) },
  ...{ "CO-needs-stuck": clockAt(12, 35) },
  ...{ "CO-needs-quiet": clockAt(12, 0), "CO-rules": clockAt(12, 8), "CO-notes": clockAt(12, 8) },
  ...{ "CO-session-stopped": clockAt(13, 46), "CO-session-ended": clockAt(13, 46), "CO-folder-gone": clockAt(13, 46) },
  ...{ "CO-folders-back": clockAt(13, 46) },
  ...{
    "CO-decided": clockAt(12, 8),
    "CO-taken-back": clockAt(12, 8),
    "CO-taking-back": clockAt(12, 8),
    "CO-opened-again": clockAt(12, 16),
    "CO-session-taken-back": clockAt(12, 8),
  },
  ...{ "CO-limit": clockAt(13, 49), "CO-limit-raised": clockAt(13, 51), "CO-done-again": clockAt(13, 51) },
  ...{ "CO-conflict": clockAt(13, 15), "CL-rows": clockAt(9, 3) },
  ...{ "CL-open": clockAt(9, 16), "CL-no-gh": clockAt(9, 16), "CL-asks": clockAt(9, 20), "CL-done": clockAt(9, 35) },
  ...{ "CL-review": clockAt(9, 35), "CL-home": clockAt(9, 42), "CL-ended": clockAt(10, 10) },
  ...{
    "CL-home-working": clockAt(9, 16),
    "CL-told": clockAt(9, 42),
    "CL-remove": clockAt(9, 16),
    "CL-words": clockAt(9, 20),
    "CL-moved": clockAt(9, 30),
    "CL-since": clockAt(10, 10),
    "CL-since-open": clockAt(10, 10),
    "CL-home-asks": clockAt(9, 20),
    "CL-home-apart": clockAt(10, 10),
  },
  ...{ "CO-back": REOPENED_AT, "CO-still-runs": clockAt(8, 58) },
  ...{
    "CO-done": clockAt(9, 11),
    "CO-landing": clockAt(9, 11),
    "CO-left-out": clockAt(9, 11),
    "CO-uncommitted": clockAt(9, 11),
    "CO-landed": clockAt(9, 15),
    "CO-pushed": clockAt(9, 15),
    "CO-landing-failed": clockAt(9, 15),
    "CO-done-pushed": clockAt(9, 15),
    "CO-done-opened": clockAt(9, 15),
    "CO-done-failed": clockAt(9, 15),
    "CO-out": clockAt(9, 11),
    "CO-out-pushed": clockAt(9, 15),
    "CO-out-opened": clockAt(9, 15),
    "CO-out-failed": clockAt(9, 15),
  },
};

/** The board's own render, in a mode. */
export const renderOf = (board: string, mode: Mode) => readFileSync(resolve(boards, `${board}-${mode}.png`));

/**
 * Writes what a page shows beside its board in both modes. The page opened in Latte: the app follows the system's theme,
 * so it needn't open again for Mocha, which comes last since `npm run draw` changes what the page then shows.
 */
export async function writeBoth(page: Page, board: string, render: (mode: Mode) => Buffer | Promise<Buffer>) {
  // The build alone too: `npm run docs:screenshots` takes the guide's pictures from here.
  const shoot = (mode: Mode) => page.screenshot({ path: resolve(out, "build", `${board}-${mode}.png`) });
  const latte = await shoot("latte");
  await page.emulateMedia({ colorScheme: "dark" });
  const build = { mocha: await shoot("mocha"), latte };
  // A board of a wide window sets its own size as it opens.
  const { width, height } = page.viewportSize() ?? {};
  for (const mode of ["mocha", "latte"] as const) {
    const path = resolve(out, `${board}-${mode}.png`);
    await sideBySide(page, `${board} · ${mode}`, await render(mode), build[mode], path, width, height);
  }
}

/** Writes each board in both modes. */
export function writesBesideBoards(all: Board[]) {
  describe("the boards beside the build in both modes", () => {
    // Side by side: each board has its own page, and one at a time they take over 6 minutes.
    it.concurrent.each(all)(
      "writes $board beside its board",
      async ({ board, keys, open, data }) => {
        const page = await browser.newPage({
          viewport: { width: 1440, height: 900 },
          colorScheme: "light",
          reducedMotion: "reduce",
          userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
          // Their boards tell the time in 24 hours.
          ...(/^((C[OL]|SV)-|New-session-when|Schedule)/.test(board) ? { locale: "en-GB" } : {}),
        });
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        // The CO, CL and SV boards were drawn with a wider sidebar than the usual one, and some of them a while after the
        // window opened.
        if (/^(C[OL]|SV)-/.test(board)) {
          await page.clock.install({ time: OPENED_AT[board] ?? clockAt(8, 41) });
          await page.addInitScript(() => {
            localStorage.setItem("moonvane.size.sidebar", "256");
            // The overview's share of the session on the boards.
            localStorage.setItem("moonvane.size.stage", "34");
          });
        }
        await page.addInitScript(installBridge, withEntries(data));
        await page.goto(url);
        await windowReady(page);
        for (const key of keys) await page.keyboard.press(key);
        await open(page);
        // The strip over a coordinator is loaded with the first one, and is empty until then.
        if (board.startsWith("CO-")) await page.locator("div.kd-plan-strip:empty").waitFor({ state: "detached" });
        // Each pane scrolls on its own: the page itself never scrolls past the window's bottom edge.
        const scrolled = await page.evaluate(() => {
          const root = document.documentElement;
          root.scrollTop = root.scrollHeight;
          return root.scrollTop;
        });
        expect(scrolled).toBe(0);
        expect(await brokenLabels(page)).toEqual([]);
        await writeBoth(page, board, (mode) => renderOf(board, mode));
        await page.close();
        expect(errors).toEqual([]);
      },
      60_000,
    );
  });
}

/** Writes each board the canvas draws only in Mocha. */
export function writesBesideMochaBoards(all: Board[]) {
  describe("the mocha-only boards beside the build", () => {
    it.each(all)(
      "writes $board beside its board",
      async ({ board, keys, open, data }) => {
        const page = await browser.newPage({
          viewport: { width: 1440, height: 900 },
          colorScheme: "dark",
          reducedMotion: "reduce",
          userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
        });
        const errors: string[] = [];
        page.on("pageerror", (e) => errors.push(e.message));
        await page.addInitScript(installBridge, withEntries(data));
        await page.goto(url);
        await windowReady(page);
        for (const key of keys) await page.keyboard.press(key);
        await open(page);
        expect(await brokenLabels(page)).toEqual([]);
        const build = await page.screenshot({ path: resolve(out, "build", `${board}-mocha.png`) });
        await sideBySide(page, `${board} · mocha`, renderOf(board, "mocha"), build, resolve(out, `${board}-mocha.png`));
        await page.close();
        expect(errors).toEqual([]);
      },
      60_000,
    );
  });
}
