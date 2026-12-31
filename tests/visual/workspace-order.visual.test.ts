import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Browser } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { launch } from "./pages.js";
import { windowReady } from "./window-ready.js";

/** The order of the sidebar's workspaces in the built window, drawn in dist/screenshots. */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4189, strictPort: false },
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

const now = Date.now();
const MIN = 60_000;
const cwd = "/Users/me/Projects/moonvane";
const base = { cwd, state: "running" as const, startedAt: now - 90 * MIN };
const hello = {
  ...{ type: "hello", context: { cwd, forkOf: null, sessionId: null }, auth: "subscription", threadId: "t" },
  ...{ messages: [], cards: [], openScreens: [], busy: false, handover: null, stopped: false },
};
const data: BridgeData = {
  past: [],
  sessions: [
    { ...base, id: "1", title: "Quieter status bar", activeAt: now - 26 * 60 * MIN },
    { ...base, id: "2", title: "Clickable diagram nodes", activeAt: now - 12 * MIN },
    {
      ...{ ...base, id: "3", title: "Fall back to the built-in browser", activeAt: now - 60 * MIN },
      sinceLooked: { added: 195, removed: 25, turns: 0, at: now - 40 * MIN },
    },
    { ...base, id: "4", title: "Rewind keeps drafts", activeAt: now - 3 * MIN },
  ],
  said: { "1": [hello], "2": [hello], "3": [hello], "4": [hello] },
  waiting: [],
  inbox: { state: "signed-out" },
  diffs: [],
};

/** A row of its own for a session, pinned or not. */
const alone = (id: string, pinned?: number) => ({
  ...{ id: `w${id}`, focus: id, ...(pinned === undefined ? {} : { pinned }) },
  root: { kind: "pane" as const, id: `p${id}`, tabs: [id], active: id },
});
const question = {
  ...{ kind: "question", id: "q1", sessionId: "3" },
  questions: [
    { question: "Which one?", header: "Which", multiSelect: false, options: [{ label: "A", description: "" }] },
  ],
};

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("puts a pinned workspace first, then the one that needs you, in %s", async (mode, colorScheme) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme });
  const said = { ...data.said, "3": [{ ...hello, cards: [question] }] };
  const workspaces = [alone("1"), alone("2"), alone("3"), alone("4", 1)];
  await page.addInitScript(installBridge, { ...data, said, workspaces });
  await page.goto(url);
  await windowReady(page);
  const names = () => page.locator(".kd-sidebar-list .kd-session-name").allTextContents();
  await expect
    .poll(names)
    .toEqual([
      "Rewind keeps drafts",
      "Fall back to the built-in browser",
      "Quieter status bar",
      "Clickable diagram nodes",
    ]);
  // Solid and in the accent, so it is seen at a glance beside the words.
  const pin = page.getByRole("img", { name: "Pinned," });
  const accent = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = "var(--accent)";
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  });
  expect(await pin.evaluate((e) => getComputedStyle(e).fill)).toBe(accent);
  await page.screenshot({ path: resolve(shots, `workspace-pinned-${mode}.png`) });
  await page.getByRole("button", { name: /^Pinned,\s*Rewind/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Unpin workspace" }).waitFor();
  await page.screenshot({ path: resolve(shots, `workspace-pin-menu-${mode}.png`) });
  await page.close();
});

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("sorts the workspaces by recent activity from the heading, in %s", async (mode, colorScheme) => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme });
  await page.addInitScript(installBridge, data);
  await page.goto(url);
  await windowReady(page);
  const names = () => page.locator(".kd-sidebar-list .kd-session-name").allTextContents();
  await page.locator(".kd-sidebar-list").getByText("Idle · 1d").waitFor();
  expect((await names())[0]).toBe("Quieter status bar");
  await page.getByRole("button", { name: "List view" }).click();
  await page.getByRole("menuitemradio", { name: "Recent activity" }).waitFor();
  await page.screenshot({ path: resolve(shots, `workspace-sort-menu-${mode}.png`) });
  await page.getByRole("menuitemradio", { name: "Recent activity" }).click();
  await expect
    .poll(names)
    .toEqual([
      "Rewind keeps drafts",
      "Clickable diagram nodes",
      "Fall back to the built-in browser",
      "Quieter status bar",
    ]);
  await page.keyboard.press("Escape");
  await page.getByRole("menu").waitFor({ state: "hidden" });
  await page.mouse.move(900, 500);
  await page.screenshot({ path: resolve(shots, `workspace-sorted-${mode}.png`) });
  await page.setViewportSize({ width: 900, height: 900 });
  // The window folds the sidebar to its rail a frame after the resize.
  await page.getByRole("button", { name: "List view" }).waitFor({ state: "hidden" });
  await page.close();
});
