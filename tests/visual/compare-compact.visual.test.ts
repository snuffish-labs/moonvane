import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TURN_FLAG, type TurnInfo } from "@moonvane/core/protocol";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { cartHello, compactedHello, edit, read, said } from "../../src/renderer/example/cart.js";
import { brokenLabels } from "./labels.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** The compact part of `npm run compare`: a chat whose conversation was compacted, or is right now, beside its boards. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let base: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4430, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  base = local;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  mkdirSync(resolve(out, "build"), { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

const MIN = 60_000;
const now = new Date(2026, 11, 28, 16, 44).getTime();
/** Three turns, and then a compact that runs: the one you sent, or one Claude Code does by itself in a turn. */
function compacting(yours: boolean) {
  const cart = cartHello(now - 60 * MIN, false);
  const asked = (id: string, text: string, info: TurnInfo) => ({
    ...{ id, role: "user" as const, parts: [said(text)] },
    metadata: { [TURN_FLAG]: info },
  });
  const next = "The refund email has the same problem. Use the shared lines there too.";
  const work = [...read("refund-email.tsx"), ...edit("refund-email.tsx", 9, 6), ...edit("refund-email.test.ts", 31)];
  const turn = yours
    ? [asked("u4", "/compact", { startedAt: now - 41_000, compacting: { asked: true, tokens: 142_000 } })]
    : [
        asked("u4", next, { startedAt: now - 6 * MIN, compacting: { asked: false } }),
        { id: "a4", role: "assistant" as const, parts: work },
      ];
  // Short enough to see what runs under it.
  const answer =
    "The order total is now rounded once, and the receipt lines always add up to it.\n\nAll 212 tests pass.";
  const before = { id: "a3", role: "assistant" as const };
  const parts = [...read("total.ts"), ...edit("vat.ts", 18), ...edit("total.ts", 2, 2), said(answer)];
  const messages = [...cart.messages.slice(0, -1), { ...before, parts }, ...turn];
  return { ...cart, busy: true, subagents: [], messages };
}

const dataOf = (hello: object): BridgeData => ({
  ...{ past: [], waiting: [], inbox: { state: "signed-out" }, diffs: [], said: { "1": [hello] } },
  sessions: ["Cart total rounding", "Search filters"].map((title, i) => ({
    ...{ id: String(i + 1), title, cwd: "/Users/me/work/shop-web" },
    ...{ state: "running", startedAt: now - 60 * MIN },
  })),
});

async function show(
  mode: "mocha" | "latte",
  width = 1440,
  hello: object = compactedHello(now),
  shows = "The refund email now reads",
): Promise<Page> {
  const page = await browser.newPage({
    ...{ viewport: { width, height: 900 }, locale: "en-GB", reducedMotion: "reduce" },
    colorScheme: mode === "mocha" ? "dark" : "light",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await page.clock.install({ time: now });
  await page.addInitScript(installBridge, dataOf(hello));
  await page.goto(base);
  await windowReady(page);
  await page.keyboard.press("Meta+1");
  await page.getByText(shows).waitFor();
  return page;
}
const openSummary = async (page: Page) => {
  await page.getByRole("button", { name: /^Compacted/ }).click();
  await page.getByRole("heading", { name: "What Claude goes on from" }).waitFor();
  await page.mouse.move(0, 0);
};

async function beside(page: Page, board: string, mode: "mocha" | "latte"): Promise<void> {
  expect(await brokenLabels(page)).toEqual([]);
  const build = await page.screenshot({ path: resolve(out, "build", `${board}-${mode}.png`) });
  await page.addScriptTag({ content: axe.source });
  const { violations } = (await page.evaluate("axe.run('.kd-chat')")) as axe.AxeResults;
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  const render = readFileSync(resolve(boards, `${board}-${mode}.png`));
  await sideBySide(page, `${board} · ${mode}`, render, build, resolve(out, `${board}-${mode}.png`));
  await page.close();
}
const inBoth = (...names: string[]) =>
  names.flatMap((board) => (["mocha", "latte"] as const).map((mode) => [board, mode] as const));

it.each(inBoth("CT-compact", "CT-compact-open"))(
  "writes %s in %s beside its board",
  async (board, mode) => {
    const page = await show(mode);
    if (board === "CT-compact-open") await openSummary(page);
    await beside(page, board, mode);
  },
  60_000,
);

it.each(inBoth("CT-compacting", "CT-compacting-itself"))(
  "writes %s in %s beside its board",
  async (board, mode) => {
    const yours = board === "CT-compacting";
    const page = await show(mode, 1440, compacting(yours), yours ? "Summing up" : "Compacting the conversation");
    await beside(page, board, mode);
  },
  60_000,
);

it("keeps your colour off the row and the summary in a narrow chat", async () => {
  const page = await show("mocha", 500);
  const ground = (at: string) => page.locator(at).evaluate((el) => getComputedStyle(el).backgroundColor);
  const yours = await ground(".kd-turn-mine:has(.kd-msg-user)");
  const parts = [".kd-fold[data-compact] > .kd-fold-mine", ".kd-fold[data-compact] > .kd-fold-when"];
  for (const part of parts) expect(await ground(part)).not.toBe(yours);
  await page.screenshot({ path: resolve(out, "build", "CT-compact-narrow-mocha.png") });
  await openSummary(page);
  expect(await ground(".kd-turn-mine[data-compact]")).not.toBe(yours);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(500);
  await page.screenshot({ path: resolve(out, "build", "CT-compact-open-narrow-mocha.png") });
  await page.close();
}, 60_000);
