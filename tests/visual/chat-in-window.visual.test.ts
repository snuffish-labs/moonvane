import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Card } from "@moonvane/core/protocol";
import axe from "axe-core";
import type { Browser, Locator, Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PhaseDone } from "../../src/main/plans/phase-checks.js";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { cartFolder, cartHello, printed, scrolledHello, yoursHello } from "../../src/renderer/example/cart.js";
import { clockAt, decidedInTurn, queuedSessions, windowFull } from "../../src/renderer/example/coordinator-data.js";
import { imagesHello, namedImages } from "../../src/renderer/example/images-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { drawn } from "./drawn.js";
import { launch } from "./pages.js";
import { now, past } from "./past-sessions.js";
import { windowReady } from "./window-ready.js";

/** A session's chat in the built main window: its turns, its message box, its cards and what moves. */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4175, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await launch();
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

/** The answer grows past the chat, and the log follows it: whether Stop is still in view. */
async function stopInViewAfterLongAnswer(page: Page): Promise<boolean> {
  await page
    .locator(".kd-turn-claude p")
    .last()
    .evaluate((p) => {
      p.textContent = "More of the answer. ".repeat(600);
    });
  const chat = page.locator(".kd-chat");
  await chat.evaluate((log) => log.scrollTo(0, log.scrollHeight));
  const [log, stop] = await Promise.all([
    chat.boundingBox(),
    page.getByRole("button", { name: /^Stop ?Esc/ }).boundingBox(),
  ]);
  if (!log || !stop) throw new Error("Stop isn't shown");
  return stop.y >= log.y && stop.y + stop.height <= log.y + log.height;
}

async function openOlder(page: Page) {
  for (const older of await page.locator(".kd-fold").all()) await older.click();
}

describe("the chat in two sides", () => {
  it.each([
    [1200, "28px"],
    [700, "24px"],
    [448, "21px"],
  ])("sets a finished answer for reading in a chat %d wide, its result at %s", async (width, size) => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1900 },
      colorScheme: "dark",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const data: BridgeData = {
      past,
      sessions: [
        { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
      ],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [cartHello(now, false)] },
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    await page.addStyleTag({ content: `.kd-chat { flex-basis: auto; width: ${width}px; }` });
    const answer = page.locator(".kd-turn").first().locator(".kd-turn-claude");
    await answer.locator('.kd-code[data-kind="keyword"]').first().waitFor();
    for (const mode of ["mocha", "latte"] as const) {
      await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
      await answer.screenshot({ path: resolve(shots, `answer-${width}-${mode}.png`) });
    }
    expect(await answer.locator(".kd-result > h4").evaluate((el) => getComputedStyle(el).fontSize)).toBe(size);
    const wide = await answer.evaluate((side) => ({
      cut: side.scrollWidth > side.clientWidth,
      text: Math.max(...[...side.querySelectorAll(".kd-read p")].map((p) => p.getBoundingClientRect().width)),
    }));
    expect(wide.cut).toBe(false);
    expect(wide.text).toBeLessThanOrEqual(680);
    await page.close();
  });

  // The four widths the canvas draws: both sides from 540px, yours on top under it.
  it.each([
    [1200, 320],
    [700, 217],
    [560, 173.6],
    [448, null],
  ])("cuts and overlaps nothing in a chat %d wide", async (width, mine) => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const data: BridgeData = {
      past,
      sessions: [
        { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
      ],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [cartHello(now, true)] },
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    await page.getByRole("button", { name: /^Stop ?Esc/ }).waitFor();
    await page.addStyleTag({ content: `.kd-chat { flex-basis: auto; width: ${width}px; }` });
    for (const mode of ["mocha", "latte"] as const) {
      await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
      await page.locator(".kd-chat").screenshot({ path: resolve(shots, `chat-${width}-${mode}.png`) });
    }
    await openOlder(page);
    // Your side doesn't stick over Claude's there.
    await page.locator(".kd-chat").evaluate((log) => log.scrollTo(0, 0));
    const turns = await page.locator(".kd-turn").evaluateAll((rows) =>
      rows.map((row) => {
        const [mine, claude] = [...row.children].map((el) => ({
          box: el.getBoundingClientRect().toJSON() as DOMRect,
          cut: el.scrollWidth > el.clientWidth,
        }));
        return { mine, claude };
      }),
    );
    expect(turns).toHaveLength(4);
    for (const t of turns.slice(0, 3)) {
      if (!t.mine || !t.claude) throw new Error("a turn lacks a side");
      expect([t.mine.cut, t.claude.cut]).toEqual([false, false]);
      if (mine === null) expect(t.claude.box.top).toBeGreaterThanOrEqual(t.mine.box.bottom);
      else {
        expect(t.mine.box.width).toBeCloseTo(mine, 0);
        expect(t.claude.box.left).toBe(t.mine.box.right);
      }
    }
    expect(await stopInViewAfterLongAnswer(page)).toBe(true);
    // Opened, a message taller than the chat scrolls on your side, and Stop still shows.
    await page
      .locator(".kd-said-more")
      .last()
      .evaluate((b: HTMLButtonElement) => b.click());
    await page
      .locator(".kd-said")
      .last()
      .evaluate((ask) => {
        ask.textContent = "More of the question. ".repeat(600);
      });
    expect(await stopInViewAfterLongAnswer(page)).toBe(true);
    await page.close();
  });
});

describe("the conversation with the keyboard's focus", () => {
  it("has no ring round it and still scrolls with the arrow keys", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const data: BridgeData = {
      past,
      sessions: [
        { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
      ],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [scrolledHello(now, false)] },
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    const log = page.locator(".kd-chat:visible");
    const top = () => log.evaluate((el) => el.scrollTop);
    await expect.poll(top).toBeGreaterThan(0);
    await log.focus();
    // Focused as the keyboard focuses it, which is when a ring would show.
    expect(await log.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
    expect(await log.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
    for (const mode of ["mocha", "latte"] as const) {
      await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
      await page.screenshot({ path: resolve(shots, `chat-focused-${mode}.png`) });
    }
    const before = await top();
    await page.keyboard.press("ArrowUp");
    await expect.poll(top).toBeLessThan(before);
    await page.close();
  });
});

describe("older turns (CT8)", () => {
  it.each([700, 448])(
    "leave the chat at its end each time you go to it, %i wide, with no serious or critical axe issues",
    async (width) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: "dark",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const sessions = ["Cart total rounding", "Search filters"].map((title, i) => ({
        id: String(i + 1),
        title,
        cwd: "/Users/me/work/shop-web",
        state: "running" as const,
        startedAt: now,
      }));
      const data: BridgeData = {
        past,
        sessions,
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
        said: { "1": [scrolledHello(now, false)], "2": [cartHello(now, false)] },
      };
      await page.addInitScript(installBridge, data);
      await page.addInitScript((w) => {
        document.addEventListener("DOMContentLoaded", () => {
          const style = document.createElement("style");
          style.textContent = `.kd-column { flex: none; width: ${w}px; height: 784px; }`;
          document.head.append(style);
        });
      }, width);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      const log = page.locator(".kd-chat:visible");
      const top = () => log.evaluate((el) => el.scrollTop);
      /** Scrolls, and waits for the log to hear of it, a frame later. */
      const scrollTo = (y: number) =>
        log.evaluate(async (el, to) => {
          el.scrollTo(0, to);
          for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
        }, y);
      /** How far the log is from its end. */
      const left = () => log.evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
      await expect.poll(top).toBeGreaterThan(0);
      await expect.poll(left).toBe(0);

      // Left among the older ones, it comes back at its end too.
      await scrollTo(90);
      await page.keyboard.press("Meta+2");
      await page.keyboard.press("Meta+1");
      await expect.poll(left).toBe(0);

      // Its own Review doesn't lose your place, and neither does it make you stay there once you have left the session.
      await scrollTo(90);
      await page.keyboard.press("Meta+Shift+r");
      await log.waitFor({ state: "hidden" });
      await page.keyboard.press("Meta+Shift+r");
      await log.waitFor();
      await page.waitForTimeout(100);
      expect(await top()).toBe(90);
      await page.keyboard.press("Meta+Shift+r");
      await log.waitFor({ state: "hidden" });
      await page.keyboard.press("Meta+2");
      await page.keyboard.press("Meta+1");
      await page.keyboard.press("Meta+Shift+r");
      await log.waitFor();
      await expect.poll(left).toBe(0);

      // What is drawn under the newest turn after that, such as a coordinator's next step, comes into view, until you
      // press something: from then on it leaves you where you are.
      const grow = () =>
        log.evaluate(async (el) => {
          const late = document.createElement("div");
          late.style.height = "120px";
          el.querySelector(".kd-turn:not(.kd-turn-tail):nth-last-child(3) .kd-turn-claude")?.append(late);
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        });
      await grow();
      expect(await left()).toBe(0);
      await page.keyboard.press("Shift");
      await grow();
      expect(await left()).toBeGreaterThan(100);
      await scrollTo(90);

      // The keyboard opens a row and folds it again, which moves neither the focus nor the row.
      const row = log.locator(".kd-fold").nth(2);
      const y = async () => Math.round((await row.boundingBox())?.y ?? 0);
      await row.focus();
      const before = await y();
      await page.keyboard.press("Enter");
      await log.getByRole("button", { name: "Fold this turn" }).waitFor();
      expect(await row.evaluate((el) => el === el.ownerDocument.activeElement)).toBe(true);
      expect(await y()).toBe(before);
      await page.addScriptTag({ content: axe.source });
      for (const colorScheme of ["dark", "light"] as const) {
        await page.emulateMedia({ colorScheme });
        const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
        const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      }
      await page.keyboard.press("Enter");
      expect(await y()).toBe(before);

      // Sent from inside a long answer, a message folds it and comes into view.
      await log.getByText("Your three orders").evaluate((el) => el.scrollIntoView({ block: "center" }));
      await scrollTo((await top()) - 1);
      await page.locator(".kd-composer:visible").getByRole("textbox").fill("Thanks. Gift cards too?");
      await page.keyboard.press("Enter");
      await log.getByRole("button", { name: /^Fix it properly now/, expanded: false }).waitFor();
      await expect.poll(left).toBe(0);
      await page.close();
    },
  );
});

describe("a coordinator's conversation", () => {
  it("is at its end each time you go to it, and where you scrolled to when you come back from Landing", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 420 },
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await page.addInitScript(installBridge, withEntries(decidedInTurn("newest")));
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    const log = page.locator(".kd-chat:visible");
    const top = () => log.evaluate((el) => Math.round(el.scrollTop));
    const left = () => log.evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
    await expect.poll(top).toBeGreaterThan(40);
    await expect.poll(left).toBe(0);

    await log.evaluate((el) => el.scrollTo(0, 20));
    await page.getByRole("tab", { name: "Landing" }).click();
    await log.waitFor({ state: "hidden" });
    await page.getByRole("tab", { name: "Conversation" }).click();
    await log.waitFor();
    // Long enough for a late scroll of the chat to have moved it.
    await page.waitForTimeout(200);
    expect(await top()).toBe(20);

    await page.keyboard.press("Meta+0");
    await log.waitFor({ state: "hidden" });
    await page.keyboard.press("Meta+1");
    await expect.poll(left).toBe(0);
    await page.close();
  });
});

describe("Look at what a coordinator decided (CO6)", () => {
  it.each(["newest", "older"] as const)("shows the list in the %s turn, each time", async (turn) => {
    const page = await browser.newPage({
      // So low that the list isn't in view by itself.
      viewport: { width: 1440, height: 420 },
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(installBridge, withEntries(decidedInTurn(turn)));
    await page.goto(url);
    await windowReady(page);
    const log = page.locator(".kd-chat:visible");
    const list = log.locator("[data-decided]");
    /** How much of the list the log shows, from 0 to 1. */
    const seen = () =>
      list.evaluate((el) => {
        const [l, box] = [el.getBoundingClientRect(), el.closest(".kd-chat")?.getBoundingClientRect()];
        if (!box) return 0;
        const height = Math.min(l.bottom, box.bottom) - Math.max(l.top, box.top);
        return Math.max(0, height) / Math.min(l.height, box.height);
      });
    const look = async () => {
      await page.keyboard.press("Meta+0");
      await page.getByRole("button", { name: /^Look at what/ }).click();
      await list.waitFor();
      // It goes there two frames after the chat is shown, and stays.
      await expect.poll(seen).toBeGreaterThan(0.99);
      // Long enough for a late scroll of the chat to have moved it.
      await page.waitForTimeout(200);
      expect(await seen()).toBeGreaterThan(0.99);
      expect(await log.locator('.kd-fold[aria-expanded="true"]').count()).toBe(turn === "older" ? 1 : 0);
    };
    // Before the conversation was ever shown, then with it drawn and the turn still open.
    await look();
    await log.evaluate((el) => el.scrollTo(0, 0));
    await look();
    if (turn === "older") {
      await log.getByRole("button", { name: "Fold this turn" }).click();
      await list.waitFor({ state: "detached" });
      await look();
    }
    expect(errors).toEqual([]);
    await page.close();
  });
});

describe("a session that waits in the queue (CO10)", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "shows its brief and what it waits for, with no serious or critical axe issues, in %s",
    async (mode, scheme) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: scheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      await page.addInitScript(installBridge, queuedSessions());
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      await page.getByRole("region", { name: /^Queued · 1/ }).waitFor();
      await page.screenshot({ path: resolve(shots, `queue-overview-${mode}.png`) });
      await page.addScriptTag({ content: axe.source });
      for (const [name, says] of [
        ["Fix build 1223.4", "Nothing has run yet. MoonVane starts this session when one of the others is done."],
        ["#4231 Totals", "MoonVane couldn't start this session at its turn."],
      ] as const) {
        await page
          .locator(".kd-coordinator-overview")
          .getByRole("button", { name: new RegExp(`^${name}`) })
          .click();
        const chat = page.getByRole("region", { name: "Queued session" }).filter({ visible: true });
        await chat.getByText(says).waitFor();
        await page.screenshot({ path: resolve(shots, `queued-${says.length}-${mode}.png`) });
        // Nothing can be written to it, so it covers the message box: this is what a click there would hit.
        const covered = await page
          .getByRole("textbox", { name: "Message Claude" })
          .filter({ visible: true })
          .evaluate((el) => {
            const { x, y, width, height } = el.getBoundingClientRect();
            return document.elementFromPoint(x + width / 2, y + height / 2)?.closest(".kd-queue-chat") !== null;
          });
        expect(covered).toBe(true);
        const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
        expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
        await page.keyboard.press("Meta+1");
      }
      await page.close();
    },
  );

  it("keeps the overview's header in view while its cards scroll", async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 460 }, reducedMotion: "reduce" });
    await page.addInitScript(installBridge, queuedSessions());
    await page.goto(url);
    await windowReady(page);
    await page.locator(".kd-sidebar").getByText("Coordinator · shop-web").click();
    const tools = page.getByRole("button", { name: /^Maximize ?Ctrl⇧S$/ });
    await tools.waitFor();
    const scrolled = await page.locator(".kd-session-stage-pane:visible").evaluate((pane) => {
      pane.scrollTo(0, pane.scrollHeight);
      return pane.scrollTop;
    });
    expect(scrolled).toBeGreaterThan(100);
    await page.screenshot({ path: resolve(shots, "overview-scrolled.png") });
    // What a click on it would hit.
    const hit = await tools.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
    });
    expect(hit).toBe(true);
    await page.close();
  });
});

describe("a coordinator that the 5-hour window holds back (CO10)", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)("is raised for today by a key, with no serious or critical axe issues, in %s", async (mode, scheme) => {
    const page = await browser.newPage({
      viewport: { width: 900, height: 900 },
      colorScheme: scheme,
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await page.clock.setFixedTime(clockAt(14, 9));
    await page.addInitScript(installBridge, windowFull(false));
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    await page.getByRole("button", { name: "Raise for today" }).waitFor();
    await page.screenshot({ path: resolve(shots, `window-full-${mode}.png`) });
    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
    const raised = () => page.evaluate(() => (window as unknown as { raised?: boolean }).raised === true);
    // A letter for the message as long as that has the focus.
    await page.keyboard.press("Meta+L");
    await page.keyboard.press("Shift+L");
    expect(await raised()).toBe(false);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Shift+L");
    expect(await raised()).toBe(true);
    await page.close();
  });
});

describe("a session started from a handoff (CT8)", () => {
  it.each([700, 448])(
    "keeps the strip on top and the earlier phase's answer in view in a chat %i wide, with no serious or critical axe issues",
    async (width) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: "dark",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const data: BridgeData = {
        past,
        sessions: [
          {
            id: "1",
            title: "Cart total rounding",
            cwd: "/Users/me/work/shop-web",
            state: "running",
            startedAt: now,
            handoff: {
              file: "/Users/me/work/shop-web/docs/handoffs/2-to-3.md",
              phase: 2,
              tokens: 2100,
              from: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b",
              at: now - 3 * 60_000,
            },
          },
        ],
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
        answer:
          "Three: `card_declined`, `requires_action` and `network`.\n\nOnly `network` is retried.\n\n- Once\n- Then again",
        said: { "1": [scrolledHello(now, false)] },
      };
      await page.addInitScript(installBridge, data);
      await page.addInitScript((w) => {
        document.addEventListener("DOMContentLoaded", () => {
          const style = document.createElement("style");
          style.textContent = `.kd-column { flex: none; width: ${w}px; height: 784px; }`;
          document.head.append(style);
        });
      }, width);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      const log = page.locator(".kd-chat:visible");
      const strip = page.locator(".kd-handoff-banner:visible");
      /** The part is whole inside the log. */
      const inView = (selector: string) =>
        log.evaluate((el, at) => {
          const part = el.querySelector(at)?.getBoundingClientRect();
          const box = el.getBoundingClientRect();
          return !!part && part.top >= box.top - 1 && part.bottom <= box.bottom + 1;
        }, selector);

      // Asked from among the older turns, the field comes into view, and so does the taller answer.
      await log.evaluate((el) => el.scrollTo(0, 0));
      await strip.getByRole("button", { name: "Ask phase 2" }).click();
      await expect.poll(() => inView(".kd-phase-ask-input")).toBe(true);
      await page.keyboard.type("Which error kinds can confirm() throw?");
      await page.keyboard.press("Enter");
      await log.getByRole("button", { name: "Add to this chat" }).waitFor();
      await expect.poll(() => inView(".kd-phase-ask")).toBe(true);
      expect(await strip.isVisible()).toBe(true);
      expect(await strip.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await log.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

      await page.addScriptTag({ content: axe.source });
      for (const colorScheme of ["dark", "light"] as const) {
        await page.emulateMedia({ colorScheme });
        await page.screenshot({
          path: resolve(shots, `ask-phase-${width}-${colorScheme === "dark" ? "mocha" : "latte"}.png`),
        });
        const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
        const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      }

      // Added, the exchange is your next message, and its turn is gone.
      await log.getByRole("button", { name: "Add to this chat" }).click();
      await log.getByText("I asked phase 2's session: Which error kinds can confirm() throw?").waitFor();
      expect(await log.locator(".kd-phase-ask").count()).toBe(0);
      await page.close();
    },
  );
});

describe("the message box on your side (CT6)", () => {
  // The chat's width on the boards, forced on the column: the box and what stands over it follow it, not the window.
  it.each([448, 700])(
    "holds a queued message and its hints at %i, and keeps the newest output in view",
    async (width) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: "dark",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const data: BridgeData = {
        past,
        sessions: [
          { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
        ],
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
        said: { "1": [cartHello(now, true)] },
      };
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      await page.getByRole("button", { name: /^Stop ?Esc/ }).waitFor();
      await page.addStyleTag({ content: `.kd-column { flex: none; width: ${width}px; height: 784px; }` });
      const box = page.getByRole("textbox", { name: "Message Claude" });
      const shoot = async (name: string) => {
        for (const mode of ["mocha", "latte"] as const) {
          await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
          await page
            .locator(".kd-column")
            .screenshot({ path: resolve(shots, `message-box-${name}-${width}-${mode}.png`) });
        }
      };
      const fromBottom = () =>
        page.locator(".kd-chat").evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
      await expect.poll(fromBottom).toBe(0);
      await box.fill("Check gift cards too, they skip the cart.");
      await box.press("Enter");
      await page.getByRole("button", { name: "Send now" }).waitFor();
      await expect.poll(fromBottom).toBe(0);
      await box.blur();
      // One line at rest, as on the board.
      expect((await box.boundingBox())?.height).toBeLessThan(30);
      await shoot("queued");
      expect(await page.locator(".kd-composer").evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
      await box.fill("! npm run lint");
      await shoot("shell");
      // The text scrolls once it is 160px tall, and the band never takes the chat's last output with it.
      await box.fill("One more line\n".repeat(30));
      expect((await box.boundingBox())?.height).toBe(160);
      await expect.poll(fromBottom).toBe(0);
      // It grows when the chat gets narrower too, not only as you type.
      await box.fill("Check the gift cards too, they skip the cart today. ");
      await page.addStyleTag({ content: ".kd-column { width: 300px !important; }" });
      expect(await box.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(false);
      await page.close();
    },
  );
});

describe("an empty session (CT10)", () => {
  // The trust card comes before the first message, so it stands in the sky.
  const trust = {
    id: "t1",
    kind: "trust",
    cwd: "/Users/me/work/shop-web",
    settings: { files: ["CLAUDE.md"], hooks: [], mcpServers: [], unreadable: [] },
  };
  // With all it can show and with nothing (no git, no earlier session), at the chat's widths; one as short as a split.
  it.each([
    [1200, 784, "full"],
    [700, 784, "full"],
    [700, 784, "nothing"],
    [448, 784, "full"],
    [448, 784, "nothing"],
    [300, 500, "full"],
    [700, 784, "card"],
  ] as const)(
    "draws the sky at %i by %i with %s, with no serious or critical axe issues",
    async (width, height, has) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const data: BridgeData = {
        past,
        sessions: [{ id: "1", title: "shop-web", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now }],
        waiting: [],
        inbox: { state: "signed-out" },
        diffs: [],
        said: { "1": [{ ...cartHello(now, false), messages: [], cards: has === "card" ? [trust] : [] }] },
        ...(has === "full" ? { folder: cartFolder(now) } : {}),
      };
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      await page.getByRole("heading", { name: "What’s next in shop-web?" }).waitFor();
      if (has === "full") await page.getByRole("button", { name: "Continue Cart total rounding" }).waitFor();
      await page.addStyleTag({ content: `.kd-column { flex: none; width: ${width}px; height: ${height}px; }` });
      const box = page.getByRole("textbox", { name: "Message Claude" });
      if (has === "card") await page.getByRole("button", { name: /Trust and load/ }).waitFor();
      else await box.focus();
      const column = page.locator(".kd-column");
      expect(await column.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
      // Typing in a sky taller than its pane leaves it where the reader has scrolled it.
      await box.evaluate((el) => el.scrollIntoView({ block: "start" }));
      const scrolled = await column.evaluate((el) => el.scrollTop);
      await box.fill("Hi");
      expect(await column.evaluate((el) => el.scrollTop)).toBe(scrolled);
      await box.fill("");
      await column.evaluate((el) => el.scrollTo(0, 0));
      // The ground reaches the chat's foot, or stands under the rows once they scroll.
      const foot = await column.evaluate((el) => {
        const ground = el.querySelector(".kd-ground")?.getBoundingClientRect();
        return Math.abs((ground?.bottom ?? 0) + el.scrollTop - el.getBoundingClientRect().top - el.scrollHeight);
      });
      expect(foot).toBeLessThan(1);
      for (const mode of ["mocha", "latte"] as const) {
        await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
        await column.screenshot({ path: resolve(shots, `empty-session-${has}-${width}-${mode}.png`) });
        await page.addScriptTag({ content: axe.source });
        const results = (await page.evaluate("axe.run(document.querySelector('.kd-column'))")) as axe.AxeResults;
        const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
        expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      }
      await page.close();
    },
  );
});

describe("the moon of an empty session (CT11)", () => {
  it.each([1200, 700, 448])("lands on the Spark beside Working in a chat %i wide", async (width) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
    const data: BridgeData = {
      past,
      sessions: [{ id: "1", title: "shop-web", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now }],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [{ ...cartHello(now, false), messages: [], subagents: [] }] },
      folder: cartFolder(now),
    };
    await page.addInitScript(installBridge, data);
    // From the page's start: how long a move lasts is read once, and the moon rises as soon as the session is drawn.
    await page.addInitScript(() => {
      const slow = new CSSStyleSheet();
      slow.replaceSync(":root { --motion-send: 60000ms; --motion-rise: 50000ms; }");
      document.adoptedStyleSheets = [slow];
    });
    await page.goto(url);
    await page
      .getByRole("button", { name: /shop-web/ })
      .first()
      .click();
    const box = page.getByRole("textbox", { name: "Message Claude" });
    await box.waitFor();
    await page.addStyleTag({
      content: `.kd-column { flex: none; width: ${width}px; height: 784px; }`,
    });
    await box.fill("Gift cards skip the cart total. Fix it.");
    await box.press("Enter");
    await page.locator(".kd-sky-leaving").waitFor({ state: "attached" });
    await page.evaluate(`window.say({ type: "busy", busy: true })`);
    await page.locator(".kd-turn-state > .kd-spark").waitFor();
    const [flying, spark] = await page.locator(".kd-column").evaluate((column) => {
      for (const move of column.getAnimations({ subtree: true })) {
        if (move.effect?.getComputedTiming().duration !== 60_000) continue;
        move.pause();
        move.currentTime = 59_999;
      }
      return [".kd-sky-leaving .kd-spark-star", ".kd-turn-state .kd-spark-star"].map((at) => {
        const { left, top, width, height } = column.querySelector(at)?.getBoundingClientRect() ?? new DOMRect();
        return { x: left + width / 2, y: top + height / 2, width };
      });
    });
    expect(Math.abs((flying?.x ?? 0) - (spark?.x ?? 99))).toBeLessThan(0.5);
    expect(Math.abs((flying?.y ?? 0) - (spark?.y ?? 99))).toBeLessThan(0.5);
    expect(spark?.width).toBeGreaterThan(0);
    expect(Math.abs((flying?.width ?? 0) - (spark?.width ?? 99))).toBeLessThan(0.5);
    await page.close();
  });
});

describe("the subagents in a narrow window", () => {
  it("take the chat's place until they close, and stand beside it once there is room", async () => {
    const page = await browser.newPage({ viewport: { width: 800, height: 900 } });
    await page.addInitScript(installBridge, {
      past,
      sessions: [{ id: "1", title: "shop-web", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now }],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [cartHello(now, false)] },
      folder: cartFolder(now),
    } satisfies BridgeData);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("ControlOrMeta+1");
    const chat = page.getByRole("textbox", { name: "Message Claude" });
    await chat.waitFor();
    await page.keyboard.press("ControlOrMeta+Shift+a");
    const pane = page.getByRole("region", { name: "Subagents" });
    await pane.waitFor();
    await chat.waitFor({ state: "hidden" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await chat.waitFor();
    expect(await pane.isVisible()).toBe(true);
    await page.setViewportSize({ width: 800, height: 900 });
    await chat.waitFor({ state: "hidden" });
    await page.keyboard.press("Escape");
    await chat.waitFor();
    expect(await pane.count()).toBe(0);
    await page.close();
  });
});

describe("the message box in a short chat (issues 981 and 999)", () => {
  const card: Card = {
    id: "c",
    kind: "approval",
    tool: "Bash",
    detail: "npm run build && \\\n".repeat(60),
    rule: "Bash(npm run build:*)",
  };
  const handoff = {
    file: "/Users/me/work/shop-web/docs/handoffs/1-to-2.md",
    phase: 1,
    tokens: 900,
    from: "0",
    at: now,
  };
  const bottom = async (at: Locator) => {
    const b = await at.boundingBox();
    return (b?.y ?? 0) + (b?.height ?? 0);
  };
  const right = async (at: Locator) => {
    const b = await at.boundingBox();
    return (b?.x ?? 0) + (b?.width ?? 0);
  };
  const pasteInto = (box: Locator, base64: string, type = "image/png") =>
    box.evaluate(
      (el, { base64, type }) => {
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const clipboardData = new DataTransfer();
        clipboardData.items.add(new File([bytes], "shot", { type }));
        el.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
      },
      { base64, type },
    );
  /** Queued messages are down to a line each, with a whole one in sight. */
  const expectOneLine = async (queued: Locator) => {
    const first = queued.getByRole("listitem").first();
    expect((await first.boundingBox())?.height).toBeLessThan(40);
    expect(await bottom(first)).toBeLessThanOrEqual(await bottom(queued));
  };
  /** Send stands whole inside the box, and the box inside the chat. */
  const expectSendInBox = async (page: Page) => {
    const [send, frame] = await Promise.all([
      page.getByRole("button", { name: /^Send( instead)? ?↵/ }).boundingBox(),
      page.locator(".kd-composer-frame").boundingBox(),
    ]);
    expect(send?.y ?? 0).toBeGreaterThan(frame?.y ?? 0);
    expect(await bottom(page.locator(".kd-composer-frame"))).toBeLessThan(await bottom(page.locator(".kd-column")));
  };
  /** The card shows all its answers, on two rows too, and the first line of the command they are for. */
  const expectAsks = async (page: Page) => {
    const [slot, command, answers] = await Promise.all([
      page.locator(".kd-band-slot").boundingBox(),
      page.locator(".kd-band .kd-card-detail").boundingBox(),
      page.locator(".kd-band .kd-card-actions").boundingBox(),
    ]);
    const top = slot?.y ?? 0;
    expect(command?.y ?? 0).toBeGreaterThan(top);
    expect((answers?.y ?? 0) - (command?.y ?? 0)).toBeGreaterThan(24);
    expect((answers?.y ?? 0) + (answers?.height ?? 0)).toBeLessThanOrEqual(top + (slot?.height ?? 0));
  };
  /** In a short or narrow chat the handoff strip is a button high, with its buttons beside the words. */
  const expectStripInLine = async (page: Page, width: number, height: number) => {
    if (height > 480 && width > 540) return;
    expect((await page.locator(".kd-handoff-banner").boundingBox())?.height).toBeLessThan(48);
  };
  /** A session at work, with the card and a handoff banner unless nothing waits. */
  const running = (waits: string): BridgeData => {
    const cards = waits === "nothing" ? [] : [card];
    return {
      past,
      sessions: [
        {
          id: "1",
          title: "Cart total rounding",
          cwd: "/Users/me/work/shop-web",
          state: "running",
          startedAt: now,
          ...(cards.length ? { handoff } : {}),
        },
      ],
      waiting: cards.map((c) => ({ sessionId: "1", since: now - 5 * 60_000, card: c })),
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [{ ...cartHello(now, true), cards }] },
    };
  };
  const queueThree = async (box: Locator, queued: Locator) => {
    for (const [i, text] of ["Check gift cards too.", "Then run the refund tests.", "Say what changed."].entries()) {
      await box.fill(text);
      await box.press("Enter");
      await queued.getByRole("listitem").nth(i).waitFor();
    }
  };
  const askApproval = async (page: Page) => {
    await page.evaluate(`window.say(${JSON.stringify({ ...cartHello(now, true), cards: [card] })})`);
    await page.getByText("Approve Bash?").first().waitFor();
  };
  it.each([
    [448, 350, "nothing"],
    [700, 350, "nothing"],
    [280, 350, "an approval under a banner"],
    [448, 350, "an approval under a banner"],
    [700, 350, "an approval under a banner"],
    // Just above and below the height where the queued messages and the images go to one line.
    [280, 480, "an approval under a banner"],
    [448, 480, "an approval under a banner"],
    [280, 481, "an approval under a banner"],
    [448, 481, "an approval under a banner"],
  ] as const)(
    "keeps Send in sight at %i by %i with %s waiting, queued messages and a long draft",
    async (width, height, waits) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: "dark",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      // What you write while an approval waits goes in at once, so the queued messages were there before it.
      await page.addInitScript(installBridge, { ...running(waits), said: { "1": [cartHello(now, true)] } });
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      const box = page.getByRole("textbox", { name: "Message Claude" });
      const queued = page.getByRole("list", { name: "Queued messages" });
      await queueThree(box, queued);
      await page.addStyleTag({ content: `.kd-column { flex: none; width: ${width}px; height: ${height}px; }` });
      if (waits !== "nothing") await askApproval(page);
      await box.fill(Array.from({ length: 10 }, (_, i) => `Line ${i + 1} of the draft`).join("\n"));
      for (const mode of ["mocha", "latte"] as const) {
        await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
        const name = `message-box-short-${waits.replaceAll(" ", "-")}-${width}x${height}-${mode}.png`;
        await page.locator(".kd-column").screenshot({ path: resolve(shots, name) });
      }
      const column = await bottom(page.locator(".kd-column"));
      const frame = await bottom(page.locator(".kd-composer-frame"));
      expect(await bottom(page.locator(".kd-composer"))).toBeLessThanOrEqual(column);
      expect(frame).toBeLessThan(column);
      expect(await bottom(page.getByRole("button", { name: /^Send( instead)? ?↵/ }))).toBeLessThan(frame);
      expect(await bottom(box)).toBeLessThan(frame);
      if (waits === "nothing") {
        // The queued messages give way before the text loses a line, and keep about one of theirs.
        expect((await box.boundingBox())?.height).toBeCloseTo(160, 0);
        expect((await queued.boundingBox())?.height).toBeGreaterThanOrEqual(48);
      } else {
        await expectStripInLine(page, width, height);
        if (height <= 480) await expectOneLine(queued);
        // The buttons never squeeze the first message's words out of sight.
        else expect(await bottom(queued.locator(".kd-queued-words").first())).toBeLessThanOrEqual(await bottom(queued));
        await expectAsks(page);
      }
      // Attach files never squeezes the text to a word a line.
      expect((await box.boundingBox())?.width).toBeGreaterThan(60);
      // A pasted image stays in sight too, with the button that removes it.
      await pasteInto(box, await picture(page));
      const remove = page.getByRole("button", { name: "Remove pasted image 1" });
      await remove.waitFor();
      await page.locator(".kd-column").screenshot({
        path: resolve(shots, `message-box-short-image-${waits.replaceAll(" ", "-")}-${width}x${height}.png`),
      });
      expect(await bottom(remove)).toBeLessThanOrEqual(await bottom(page.locator(".kd-attachments")));
      expect(await bottom(page.getByRole("button", { name: /^Send( instead)? ?↵/ }))).toBeLessThan(column);
      expect(await right(remove)).toBeLessThanOrEqual(await right(page.locator(".kd-attachments")));
      expect((await box.boundingBox())?.width).toBeGreaterThan(60);
      if (waits !== "nothing") await expectAsks(page);
      // Nor does saying why another one didn't go in push Send out.
      await pasteInto(box, btoa("not a picture"), "image/tiff");
      await page.locator(".kd-composer").getByRole("alert").waitFor();
      await page.locator(".kd-column").screenshot({
        path: resolve(shots, `message-box-short-error-${waits.replaceAll(" ", "-")}-${width}x${height}.png`),
      });
      await expectSendInBox(page);
      await page.close();
    },
  );
});

/** A 320×180 picture, drawn by the browser. */
const picture = (page: Page) =>
  page.evaluate(() => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 320, height: 180 });
    canvas.getContext("2d")?.fillRect(0, 0, 320, 90);
    return canvas.toDataURL("image/png").slice("data:image/png;base64,".length);
  });

describe("your side of the chat", () => {
  it.each([1200, 700, 560, 448])("holds a picture, code and a long output in a chat %d wide", async (width) => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1600 },
      colorScheme: "dark",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const value = await picture(page);
    const data: BridgeData = {
      past,
      sessions: [
        { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
      ],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: {
        "1": [
          yoursHello(printed("o3", Array.from({ length: 60 }, (_, i) => `line ${i + 1}`).join("\n"), 0), {
            id: "u4",
            role: "user",
            parts: [
              { type: "image", source: { type: "data", mimeType: "image/png", value } },
              { type: "text", content: `\`\`\`ts\nconst total = ${"round(order) + ".repeat(8)}0;\n\`\`\`` },
            ],
          }),
        ],
      },
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    await page.getByRole("button", { name: "View Image 1" }).waitFor();
    await openOlder(page);
    await page.addStyleTag({ content: `.kd-chat { flex-basis: auto; width: ${width}px; }` });
    for (const mode of ["mocha", "latte"] as const) {
      await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
      await page.locator(".kd-chat").screenshot({ path: resolve(shots, `chat-yours-${width}-${mode}.png`) });
    }
    const sides = await page
      .locator(".kd-turn-mine")
      .evaluateAll((els) => els.map((el) => el.scrollWidth > el.clientWidth));
    expect(sides).not.toContain(true);
    const output = await page.locator(".kd-command-output").last().boundingBox();
    expect(output?.height).toBe(240);

    // Rewind and Copy show once the keyboard reaches them, and work from there.
    const actions = page.locator(".kd-mine-actions").first();
    await page.mouse.move(0, 0);
    await page.getByLabel("Message Claude").focus();
    expect(await actions.evaluate((el) => getComputedStyle(el).opacity)).toBe("0");
    // Hidden, they leave the pointer to what stands under them, such as a command's output.
    expect(await actions.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
    // A key first, so the focus counts as the keyboard's.
    await page.keyboard.press("Shift+Tab");
    await actions.getByRole("button", { name: "Copy" }).focus();
    expect(await actions.evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
    await page.keyboard.press("Enter");
    await page.getByText(/^(Copied|Couldn't copy) your message/).waitFor();
    await page.close();
  });
});

describe.each([
  ["mocha", "dark", ["rgb(235, 160, 172)", "rgb(186, 194, 222)", "rgb(180, 190, 254)"]],
  ["latte", "light", ["rgb(201, 37, 60)", "rgb(92, 95, 119)", "rgb(78, 94, 208)"]],
] as const)("a code block in the chat in %s", (mode, colorScheme, [parameter, doc, property]) => {
  it("takes the code roles, its parameters and comments in the bundled italic", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme,
      reducedMotion: "reduce",
    });
    const code = [
      "/** Splits a harvest into pallets. */",
      "export function split(harvest: Harvest, most = 48): Pallet[] {",
      '  if (harvest.crates.length === 0) throw new Error("No crates");',
      "  // Soft fruit goes first.",
      "  return chunk(harvest.crates, most);",
      "}",
    ].join("\n");
    const change = "-const most = 40;\n+const most = 48;";
    await page.addInitScript(installBridge, {
      past,
      sessions: [{ id: "1", title: "Pallet size", cwd: "/Users/me/work/orchard", state: "running", startedAt: now }],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: {
        "1": [
          yoursHello({
            id: "a9",
            role: "assistant",
            parts: [{ type: "text", content: `\`\`\`ts\n${code}\n\`\`\`\n\n\`\`\`diff\n${change}\n\`\`\`` }],
          }),
        ],
      },
    } satisfies BridgeData);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Control+1");
    const block = page.locator(".kd-code-block", { hasText: "Splits a harvest" });
    const token = (kind: string) => block.locator(`.kd-code[data-kind="${kind}"]`).first();
    const styleOf = (kind: string) =>
      token(kind).evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).fontStyle]);
    await token("parameter").waitFor();
    expect(await styleOf("parameter")).toEqual([parameter, "italic"]);
    expect(await styleOf("doc")).toEqual([doc, "italic"]);
    expect(await styleOf("property")).toEqual([property, "normal"]);
    // Drawn by the font's own italic, not the upright slanted by the browser.
    await page.evaluate(() => document.fonts.ready);
    expect(
      await page.evaluate(() =>
        [...document.fonts].some(
          (f) => /JetBrains Mono/.test(f.family) && f.style === "italic" && f.status === "loaded",
        ),
      ),
    ).toBe(true);
    await block.scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(shots, `chat-code-${mode}.png`) });
    await page.close();
  });
});

describe("the images Claude names", () => {
  const WIDE = "/tmp/shop/wide.png";
  /** As tall as the wide one's row or taller, and read after it. */
  const TALL = "/tmp/shop/tall.png";
  const filler = (n: number) => Array.from({ length: n }, (_, i) => `Line ${i} of the answer.`).join("\n\n");

  /** A session whose answer is `text`, each of its images read a while after the chat asks for it. */
  async function answer(text: string) {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      reducedMotion: "reduce",
      permissions: ["clipboard-read", "clipboard-write"],
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const page = await context.newPage();
    const says = imagesHello(now);
    const phone = namedImages(now)["/tmp/shop/phone.png"];
    if (!phone) throw new Error("The example has no phone.png");
    const messages = says.messages.map((m, i) =>
      i === says.messages.length - 1 ? { ...m, parts: [{ type: "text" as const, content: text }] } : m,
    );
    await page.addInitScript(installBridge, {
      past,
      sessions: [{ id: "1", title: "Screenshots", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now }],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [{ ...says, messages }] },
      named: { ...namedImages(now), [TALL]: { ...phone, file: TALL } },
    } satisfies BridgeData);
    await page.goto(url);
    await windowReady(page);
    await page.evaluate((tall) => {
      const read = window.moonvane.imageOf;
      const after = (path: string) => (path === tall ? 450 : 300);
      window.moonvane.imageOf = (id, path) =>
        new Promise((done) => setTimeout(() => done(read(id, path)), after(path)));
    }, TALL);
    await page.keyboard.press("Meta+1");
    const log = page.locator(".kd-chat:visible");
    await log.getByText("That is all.").waitFor();
    return { page, log };
  }

  it("leave the chat at its end, and what you read in its place, as they are read", async () => {
    const { page, log } = await answer(
      `The first are ${WIDE} and /tmp/shop/tall.png.\n\n${filler(60)}\n\nThe last is /tmp/shop/phone.png.\n\nThat is all.`,
    );
    const left = () => log.evaluate((el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
    await page.getByRole("button", { name: "View phone.png" }).waitFor();
    await expect.poll(left).toBe(0);
    // The first are far above, so nothing has asked for them.
    expect(await page.getByRole("button", { name: "View wide.png" }).count()).toBe(0);

    const line = log.getByText("Line 9 of the answer.");
    await line.evaluate((el) => el.scrollIntoView({ block: "start" }));
    const at = await line.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    for (const name of ["View wide.png", "View tall.png"])
      await page.getByRole("button", { name }).waitFor({ state: "attached" });
    expect(await line.evaluate((el) => Math.round(el.getBoundingClientRect().top))).toBe(at);
    await page.context().close();
  });

  it("let a scroll go all the way first", async () => {
    const { page, log } = await answer(`The first is ${WIDE}.\n\n${filler(60)}\n\nThat is all.`);
    const line = log.getByText("Line 9 of the answer.");
    const at = () => line.evaluate((el) => Math.round(el.getBoundingClientRect().top));
    await line.evaluate((el) => el.scrollIntoView({ block: "start" }));
    const from = await at();
    await log.evaluate((el) => el.scrollBy({ top: 600, behavior: "smooth" }));
    await page.getByRole("button", { name: "View wide.png" }).waitFor({ state: "attached" });
    expect(await at()).toBe(from - 600);
    await page.context().close();
  });

  it("open and are copied from their right-click menu", async () => {
    const { page } = await answer(`\`${WIDE}\`\n\nThat is all.`);
    const image = page.getByRole("button", { name: "View wide.png" });
    await image.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Copy image" }).click();
    await page.getByText("Copied the image").waitFor();
    const size = await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      const { width, height } = await createImageBitmap((await item?.getType("image/png")) as Blob);
      return [width, height];
    });
    expect(size).toEqual([1280, 580]);

    await image.click({ button: "right" });
    for (const mode of ["mocha", "latte"] as const) {
      await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
      await page.screenshot({ path: resolve(shots, `image-menu-${mode}.png`) });
    }
    await page.getByRole("menuitem", { name: "Open" }).click();
    const viewer = page.getByRole("dialog", { name: "wide.png" });
    await viewer.waitFor();
    await page.keyboard.press("Escape");
    await viewer.waitFor({ state: "hidden" });
    await page.context().close();
  });
});

describe("the dialogs the chat opens", () => {
  it("fills the window with a code block but for a margin, and fits the image viewer to its image", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: "dark",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const value = await picture(page);
    const data: BridgeData = {
      past,
      sessions: [
        { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
      ],
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: {
        "1": [
          yoursHello({
            id: "u4",
            role: "user",
            parts: [
              { type: "image", source: { type: "data", mimeType: "image/png", value } },
              { type: "text", content: "```ts\nconst total = round(order);\n```" },
            ],
          }),
        ],
      },
    };
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+1");
    const shoot = async (name: string) => {
      for (const mode of ["mocha", "latte"] as const) {
        await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
        await page.screenshot({ path: resolve(shots, `${name}-${mode}.png`) });
      }
    };

    await page
      .locator(".kd-code-block", { hasText: "const total = round(order)" })
      .last()
      .getByRole("button", { name: /^Open/ })
      .click();
    const preview = page.getByRole("dialog", { name: "File preview" });
    await preview.waitFor();
    await shoot("code-preview");
    // --space-8 (32px) on every side, and the bar runs from edge to edge inside the 1px frame.
    expect(await preview.boundingBox()).toEqual({ x: 32, y: 32, width: 1376, height: 836 });
    expect(await preview.locator(".kd-preview-bar").boundingBox()).toMatchObject({ x: 33, y: 33, width: 1374 });
    await page.keyboard.press("Escape");
    await preview.waitFor({ state: "hidden" });

    await page.getByRole("button", { name: "View Image 1" }).click();
    const viewer = page.getByRole("dialog", { name: "Image 1" });
    await viewer.waitFor();
    await shoot("image-viewer");
    // The 320px image and the frame, with none of the library's padding between them.
    expect((await viewer.boundingBox())?.width).toBe(322);
    await page.close();
  });
});

describe("what waits on you, over the message box (CT7)", () => {
  const options = ["Leave them", "Correct on resend", "Correct them all", "Ask each customer"].map((label) => ({
    label,
    description: "They keep the amounts the customer saw.",
  }));
  const cards: Record<string, Card> = {
    approval: {
      id: "c",
      kind: "approval",
      tool: "Bash",
      detail: "rm -rf .next && npm run build",
      rule: "Bash(npm run build:*)",
    },
    long: { id: "c", kind: "approval", tool: "Bash", detail: "npm run build && \\\n".repeat(60), rule: null },
    "long rule": {
      ...{ id: "c", kind: "approval", tool: "Bash", detail: "git shortlog" },
      rule: `git shortlog -sn --since=2026-01-01 -- ${"src/receipts/totals ".repeat(6)}(on cart-rounding)`,
      wider: ["git shortlog -sn *", "git shortlog *"].map((text) => ({ key: text, text })),
    },
    question: {
      id: "c",
      kind: "question",
      questions: [
        {
          question: "What should happen to receipts you already sent?",
          header: "Old receipts",
          multiSelect: false,
          options,
        },
      ],
    },
    trust: {
      id: "c",
      kind: "trust",
      cwd: "/Users/me/work/shop-web",
      settings: {
        files: [".claude/settings.json", ".mcp.json"],
        hooks: Array.from({ length: 25 }, (_, i) => ({
          event: "PostToolUse",
          matcher: "Edit",
          command: `npm run format -- ${i}`,
        })),
        mcpServers: [{ name: "shop-db", run: "npx shop-db-mcp" }],
        unreadable: [],
      },
    },
  };
  const phaseDone: PhaseDone = {
    phase: 2,
    name: "Receipts",
    plan: null,
    file: "docs/plan.md",
    ticked: true,
    tests: { command: "npm test", result: "ran", count: null, at: now - 60_000 },
    uncommitted: 0,
    pull: { number: 48, url: "https://github.com/acme/shop/pull/48" },
    tokens: 612_000,
  };
  // The chat's width on the boards, forced on the column: the band follows it, not the window.
  it.each([...Object.keys(cards), "phase"].flatMap((name) => [448, 700].map((width) => [name, width] as const)))(
    "keeps the answers of a %s in view at %i, in at most 60%% of the chat",
    async (name, width) => {
      const card = cards[name];
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme: "dark",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const data: BridgeData = {
        past,
        sessions: [
          { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
        ],
        waiting: card ? [{ sessionId: "1", since: now - 5 * 60_000, card }] : [],
        inbox: { state: "signed-out" },
        diffs: [],
        said: { "1": [{ ...cartHello(now, card !== undefined), cards: card ? [card] : [] }] },
        phasesDone: card ? {} : { "1": phaseDone },
      };
      await page.addInitScript(installBridge, data);
      await page.goto(url);
      await windowReady(page);
      await page.keyboard.press("Meta+1");
      const band = page.locator(".kd-band-slot");
      await band.locator(".kd-band").waitFor();
      await page.addStyleTag({ content: `.kd-column { flex: none; width: ${width}px; height: 784px; }` });
      for (const mode of ["mocha", "latte"] as const) {
        await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
        await page.locator(".kd-column").screenshot({ path: resolve(shots, `band-${name}-${width}-${mode}.png`) });
      }
      const seen = await band.evaluate((el) => {
        const at = el.getBoundingClientRect();
        const last = [...el.querySelectorAll("button")].at(-1)?.getBoundingClientRect();
        return {
          height: at.height,
          wide: [el, ...el.querySelectorAll(".kd-segmented")].some((part) => part.scrollWidth > part.clientWidth),
          under: (last?.bottom ?? Infinity) - at.bottom,
        };
      });
      expect(seen.height).toBeLessThanOrEqual(0.6 * 784 + 1);
      expect(seen.wide).toBe(false);
      expect(seen.under).toBeLessThanOrEqual(0);
      await page.close();
    },
  );
});

describe("what moves in the chat (CT11)", () => {
  const approval: Card = { id: "c", kind: "approval", tool: "Bash", detail: "npm run build", rule: null };

  /** The chat with Claude at work or waiting on a card, how often something was set moving, and what still moves. */
  async function chat(waits: boolean, reducedMotion: "reduce" | "no-preference") {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion });
    const data: BridgeData = {
      past,
      sessions: [
        { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
      ],
      waiting: waits ? [{ sessionId: "1", since: now - 5 * 60_000, card: approval }] : [],
      inbox: { state: "signed-out" },
      diffs: [],
      said: { "1": [{ ...cartHello(now, true), cards: waits ? [approval] : [] }] },
    };
    await page.addInitScript(`
      window.chatMoves = 0;
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (...how) {
        window.chatMoves++;
        return animate.apply(this, how);
      };`);
    await page.addInitScript(installBridge, data);
    await page.goto(url);
    await page
      .getByRole("button", { name: /Cart total rounding/ })
      .first()
      .click();
    await page
      .locator(waits ? ".kd-band" : ".kd-receipt-row")
      .first()
      .waitFor();
    return {
      page,
      moves: () => page.evaluate<number>("window.chatMoves"),
      moving: () =>
        page
          .locator(".kd-column")
          .evaluate((column) => column.getAnimations({ subtree: true }).map((a) => a.playState)),
    };
  }

  it("is nothing for what was there when the chat opened, nor while a card waits, the spinner included", async () => {
    const { page, moves, moving } = await chat(true, "no-preference");
    await expect.poll(moving).toEqual([]);
    expect(await moves()).toBe(0);
    await page.close();
  }, 60_000);

  /** Claude's turn ends, told as the session tells it: that it isn't busy first, then the messages. */
  async function end(page: Page) {
    const { messages } = cartHello(now, false);
    for (const msg of [
      { type: "busy", busy: false },
      { type: "agui", chunk: { type: "MESSAGES_SNAPSHOT", messages } },
    ])
      await page.evaluate(`window.say(${JSON.stringify(msg)})`);
    await page.getByText("Done in 14 min").waitFor();
  }

  it("is nothing at all with reduced motion, also when the turn ends", async () => {
    const { page, moves, moving } = await chat(false, "reduce");
    await end(page);
    expect([await moves(), await moving()]).toEqual([0, []]);
    await page.close();
  }, 60_000);

  // Scrolled to its end, and in a window tall enough for all of it.
  it.each([900, 3000])(
    "is the turn that folds, from where it stood in a window %i tall",
    async (height) => {
      const { page } = await chat(false, "no-preference");
      await page.setViewportSize({ width: 1440, height });
      await page.addStyleTag({ content: ":root { --motion-band: 60000ms; }" });
      await page.evaluate(`window.say(${JSON.stringify(cartHello(now, false))})`);
      await page.getByText("Done in 14 min").waitFor();
      const top = (at: string) => page.locator(at).evaluate((el) => el.getBoundingClientRect().top);
      await page.locator(".kd-chat").evaluate((log) => log.scrollTo(0, log.scrollHeight));
      const stood = await top('[data-turn="u3"]');
      const box = page.getByRole("textbox", { name: "Message Claude" });
      await box.fill("Now the refunds");
      await box.press("Enter");
      const leaving = '.kd-chat[data-leaving] > [data-turn="u3"]';
      await page.locator(leaving).waitFor();
      expect(Math.abs((await top(leaving)) - stood)).toBeLessThan(1);
      await page.close();
    },
    60_000,
  );

  // A short turn takes you to the log's end, which moves as the strip goes and the box shows all of your draft again.
  it.each([false, true])(
    "is the log on Jump to latest, which lands as without a glide (short: %s)",
    async (short) => {
      const over = scrolledHello(now, false);
      if (short)
        over.messages.splice(-1, 1, { id: "a3", role: "assistant", parts: [{ type: "text", content: "Fixed." }] });
      const landed: number[] = [];
      for (const reducedMotion of ["reduce", "no-preference"] as const) {
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion });
        const data: BridgeData = {
          past,
          sessions: [
            { id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web", state: "running", startedAt: now },
          ],
          waiting: [],
          inbox: { state: "signed-out" },
          diffs: [],
          said: { "1": [scrolledHello(now, true)] },
        };
        await page.addInitScript(installBridge, data);
        await page.goto(url);
        await page
          .getByRole("button", { name: /Cart total rounding/ })
          .first()
          .click();
        await page.addStyleTag({ content: ".kd-column { flex: none; width: 700px; height: 784px; }" });
        await page.getByRole("button", { name: /^Do shipping and discounts/ }).click();
        if (short) await page.getByRole("textbox", { name: "Message Claude" }).fill("one\ntwo\nthree\nfour\nfive\nsix");
        const log = page.locator(".kd-chat").first();
        await log.evaluate((el) => el.scrollTo(0, 80));
        await page.evaluate(`window.say(${JSON.stringify(over)})`);
        await page.getByRole("button", { name: "Jump to latest" }).click();
        const place = () => log.evaluate((el) => Math.round(el.scrollTop));
        const first = await place();
        if (reducedMotion === "reduce") {
          await drawn(page);
          landed.push(await place());
        } else {
          await expect.poll(place).toBe(landed[0]);
          expect(first).toBeLessThan(landed[0] ?? 0);
        }
        await expect.poll(() => page.locator(".kd-missed").count()).toBe(0);
        await page.close();
      }
    },
    60_000,
  );

  it("is nothing of the receipt when the turn ends in a log that follows its end", async () => {
    const { page } = await chat(false, "no-preference");
    await page.addStyleTag({ content: ":root { --motion-band: 60000ms; }" });
    await end(page);
    const under = page.locator(".kd-result + *").last();
    expect(await under.evaluate((el) => el.getAnimations().length)).toBe(0);
    await page.close();
  }, 60_000);

  it("is the turn's end, with the receipt under the result line from its first frame to its last", async () => {
    const { page } = await chat(false, "no-preference");
    // Tall enough for the whole log, so it doesn't scroll.
    await page.setViewportSize({ width: 1440, height: 3000 });
    await page.addStyleTag({ content: ":root { --motion-band: 60000ms; }" });
    await end(page);
    const gaps = await page
      .locator(".kd-result")
      .last()
      .evaluate((result) => {
        const under = result.nextElementSibling;
        const moves = [result, under].flatMap((el) => el?.getAnimations() ?? []);
        return [0, 30_000, 59_999].map((at) => {
          for (const move of moves) move.currentTime = at;
          const cut = Number.parseFloat(getComputedStyle(result).clipPath.split(" ")[2] ?? "0");
          const edge = result.getBoundingClientRect().bottom - cut;
          return Math.round((under?.getBoundingClientRect().top ?? 0) - edge);
        });
      });
    expect(gaps).toEqual([12, 12, 12]);
    await page.close();
  }, 60_000);
});
