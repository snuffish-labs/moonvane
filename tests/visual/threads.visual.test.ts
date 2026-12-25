import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { DRAFT, discussions, SUMMARY, THREADS, work } from "../../src/renderer/example/thread-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { details } from "../renderer/devops/work-item-details.js";
import { windowReady } from "./window-ready.js";

/**
 * Opens the example discussions of the DevOps mockups (boards threads and threads-empty) in the built window,
 * screenshots them to dist/screenshots and runs axe over them.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4185, strictPort: false },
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

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)(
  "shows the discussions in %s, from 900 px to ultrawide, without a serious axe issue",
  async (mode, colorScheme) => {
    const wrong: string[] = [];
    for (const [name, items] of [
      ["threads", THREADS],
      ["threads-empty", []],
    ] as const) {
      const data: BridgeData = {
        past: [],
        decisions: "[]",
        sessions: [],
        waiting: [],
        inbox: { state: "signed-out" },
        work,
        discussions: discussions([...items]),
        diffs: [],
      };
      const window = await browser.newPage({
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      window.on("pageerror", (e) => wrong.push(e.message));
      await window.addInitScript(installBridge, withEntries(data));
      await window.goto(url);
      await windowReady(window);
      await window.keyboard.press("Meta+Shift+d");
      await window.getByRole("tab", { name: /^Threads/ }).waitFor();
      // Past the sprint.
      await window.keyboard.press("Tab");
      await window.keyboard.press("Tab");
      await window.getByRole("tab", { name: /^Threads/, selected: true }).waitFor();
      await window.addScriptTag({ content: axe.source });
      for (const [width, height] of [
        [900, 1000],
        [1440, 900],
        [3440, 1440],
      ] as const) {
        await window.setViewportSize({ width, height });
        await window.screenshot({ path: resolve(shots, `${name}-${width}-${mode}.png`) });
        const spills = await window.evaluate(() => document.documentElement.scrollWidth > innerWidth);
        if (spills) wrong.push(`${name} is wider than ${width}`);
        const results = (await window.evaluate("axe.run(document)")) as axe.AxeResults;
        for (const v of results.violations)
          if (v.impact === "serious" || v.impact === "critical")
            wrong.push(`${name} ${width}: ${v.id} ${v.nodes.map((n) => n.target).join(", ")}`);
      }
      await window.close();
    }
    expect(wrong).toEqual([]);
  },
  60_000,
);

it("shows the end of a long discussion, and pages through it with the focus in the list", async () => {
  const window = await browser.newPage({ viewport: { width: 1440, height: 560 } });
  await window.addInitScript(
    installBridge,
    withEntries({
      past: [],
      decisions: "[]",
      sessions: [],
      waiting: [],
      inbox: { state: "signed-out" },
      work,
      discussions: discussions(THREADS),
      diffs: [],
    }),
  );
  await window.goto(url);
  await windowReady(window);
  await window.keyboard.press("Control+Shift+d");
  await window.getByRole("tab", { name: /^Threads/ }).click();
  await window.getByRole("button", { name: "Move the monthly payout report" }).click();
  const said = window.getByRole("list", { name: "Discussion" });
  const top = () => said.evaluate((e) => [e.scrollTop, e.scrollHeight - e.clientHeight] as const);
  const [end, most] = await top();
  expect(most).toBeGreaterThan(100);
  expect(end).toBeCloseTo(most, -1);
  // Narrower, its text takes more lines.
  await window.setViewportSize({ width: 900, height: 560 });
  await expect.poll(async () => (await top())[1]).toBeGreaterThan(most);
  await expect.poll(async () => (await top()).reduce((is, max) => max - is)).toBeLessThan(2);
  await window.setViewportSize({ width: 1440, height: 560 });
  // A click in its text leaves the list its keys.
  await said.getByText("Can two of these tasks").click();
  await window.keyboard.press("k");
  await window.getByRole("region", { name: "Alert on-call" }).waitFor();
  await window.keyboard.press("j");
  await window.getByRole("region", { name: "Move the monthly payout report" }).waitFor();
  await window.keyboard.press("PageUp");
  await expect.poll(async () => (await top())[0]).toBeLessThan(end - 100);
  await window.close();
});

it("shows a reply to the discussion that waits", async () => {
  const items = Object.fromEntries(THREADS.map(({ id, title, comments }) => [id, details(id, { title, comments })]));
  for (const colorScheme of ["dark", "light"] as const) {
    const window = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme });
    await window.addInitScript(
      installBridge,
      withEntries({
        past: [],
        decisions: "[]",
        sessions: [],
        waiting: [],
        inbox: { state: "signed-out" },
        work,
        discussions: discussions(THREADS),
        items,
        drafts: { 9012: DRAFT },
        summaries: { 9040: SUMMARY },
        diffs: [],
      }),
    );
    await window.goto(url);
    await windowReady(window);
    await window.keyboard.press("Control+Shift+d");
    await window.getByRole("tab", { name: /^Threads/ }).click();
    const mode = colorScheme === "dark" ? "mocha" : "latte";
    await window.getByRole("button", { name: "Draft with Claude" }).waitFor();
    await window.keyboard.press("d");
    await window.getByText("Claude's draft").waitFor();
    await window.screenshot({ path: resolve(shots, `threads-draft-1440-${mode}.png`) });
    await window.addScriptTag({ content: axe.source });
    const results = (await window.evaluate("axe.run(document)")) as axe.AxeResults;
    const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(serious.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual([]);
    await window.keyboard.press("e");
    const post = window.getByRole("button", { name: "Post to #9012" });
    await expect.poll(() => post.isEnabled()).toBe(true);
    // All of it shows without scrolling to it.
    const [button, foot] = await Promise.all([post.boundingBox(), window.locator(".kd-work-foot").boundingBox()]);
    expect((button?.y ?? 0) + (button?.height ?? 0)).toBeLessThan(foot?.y ?? 0);
    await window.screenshot({ path: resolve(shots, `threads-reply-1440-${mode}.png`) });
    await window.getByRole("button", { name: "Move the monthly payout report" }).click();
    await window.getByText("in short. Only you see it.").waitFor();
    await window.screenshot({ path: resolve(shots, `threads-more-1440-${mode}.png`) });
    await window.close();
  }
});

it("keeps the focus on the last discussion that waits as X moves it among the quiet ones", async () => {
  const window = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await window.addInitScript(
    installBridge,
    withEntries({
      past: [],
      decisions: "[]",
      sessions: [],
      waiting: [],
      inbox: { state: "signed-out" },
      work,
      discussions: discussions(THREADS.slice(2)),
      diffs: [],
    }),
  );
  await window.goto(url);
  await windowReady(window);
  await window.keyboard.press("Control+Shift+d");
  await window.getByRole("tab", { name: /^Threads/ }).click();
  await window.locator(".kd-thread-title", { hasText: "Alert on-call" }).click();
  await window.keyboard.press("x");
  await window.locator(".kd-threads-quiet + ul", { hasText: "Alert on-call" }).waitFor();
  expect(await window.locator(".kd-thread-title:focus").textContent({ timeout: 2000 })).toContain("Alert on-call");
  await window.keyboard.press("k");
  expect(await window.locator(".kd-threads-quiet:focus").count()).toBe(1);
  await window.close();
});

it("keeps a discussion two lines high whatever its title and its last words are, with the whole title beside it", async () => {
  const window = await browser.newPage({ viewport: { width: 1000, height: 800 } });
  const long = "Send the receipt again when the customer asks for it ".repeat(4).trim();
  await window.addInitScript(
    installBridge,
    withEntries({
      past: [],
      decisions: "[]",
      sessions: [],
      waiting: [],
      inbox: { state: "signed-out" },
      work,
      discussions: discussions(THREADS.map((t, i) => (i === 0 ? { ...t, title: long } : t))),
      diffs: [],
    }),
  );
  await window.goto(url);
  await windowReady(window);
  await window.keyboard.press("Control+Shift+d");
  await window.getByRole("tab", { name: /^Threads/ }).click();
  const rows = window.locator(".kd-thread-row");
  await rows.first().waitFor();
  const heights = await rows.evaluateAll((all) => all.map((r) => r.getBoundingClientRect().height));
  expect(long.length).toBeGreaterThan(200);
  expect(new Set(heights).size).toBe(1);
  // The title, the last words, and the row's own padding: no third line.
  const lines = await rows.first().evaluate((r) => {
    const [title, note] = [r.querySelector(".kd-thread-title"), r.querySelector(".kd-item-note")];
    if (!title || !note) throw new Error("the row has no title or no last words");
    return [title, note].map((e) =>
      Math.round(e.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(e).lineHeight)),
    );
  });
  expect(lines).toEqual([1, 1]);
  // Age and count stay whole at the right.
  const age = rows.first().locator(".kd-thread-top > .kd-item-mono");
  expect(await age.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  expect(
    await window.getByRole("heading", { level: 2, name: long }).evaluate((e) => e.scrollWidth <= e.clientWidth),
  ).toBe(true);
  expect(await window.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await window.close();
});
