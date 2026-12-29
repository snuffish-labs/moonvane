import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { railData } from "../../src/renderer/example/rail-data.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** Lands on in a session row's menu, beside board LO-menu, which is the sidebar from WORKSPACES down (decision 2101). */
const root = resolve(import.meta.dirname, "..", "..");
const out = resolve(root, "dist", "screenshots", "compare");
const SIZE = { width: 562, height: 502 };
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4440, strictPort: false },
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

function data(): BridgeData {
  const plain = railData(3);
  const [likely, onMain] = [
    ["release/2.4"],
    { branch: "main", pull: 214, files: ["src/refund.ts"], parted: "5d1e0c7a9b3f4e2d8c6a7b1f0e9d3c5b2a4f6e81" },
  ];
  const rows = [
    ["Backport the refund fix", "shop-web-2.4", "release/2.4", 4],
    ["Round refunds in 2.4", "round-refunds", "fix/round-refunds", 13],
    ["Retry failed refunds", "retry-refunds", "retry-refunds", 22],
  ] as const;
  const sessions = rows.map(([title, folder, branch, minutes], i) => ({
    ...{ id: String(i + 1), title, cwd: `/Users/me/worktrees/${folder}`, state: "running" as const },
    ...{ startedAt: Date.now() - minutes * 60_000, activeAt: Date.now() - minutes * 60_000 },
    branch: { name: branch, pushed: false },
    landsOn: { branch, main: "main", to: i === 0 ? null : "main", likely: i === 0 ? [] : likely },
    ...(i === 0 ? {} : { wouldConflict: [onMain] }),
  }));
  const hello = { ...(plain.said?.["2"]?.[0] as object), cards: [], busy: false };
  return {
    ...plain,
    sessions,
    waiting: [],
    said: Object.fromEntries(sessions.map(({ id }) => [id, [{ ...hello, threadId: id }]])),
    workspaces: sessions.map(({ id }) => ({
      ...{ id: `w${id}`, focus: id },
      root: { kind: "pane" as const, id: `p${id}`, tabs: [id] as [string], active: id },
    })),
    targets: { "2": ["release/2.4", "retry-refunds", "main", "release/2.3", "epic/checkout"] },
  };
}

it.each(["mocha", "latte"] as const)("LO-menu matches its board in %s, and lists every branch", async (mode) => {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    colorScheme: mode === "mocha" ? "dark" : "light",
    reducedMotion: "reduce",
    // The board is drawn on a Mac.
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await page.addInitScript(installBridge, data());
  await page.goto(url);
  await windowReady(page);
  await page.locator(".kd-sidebar .kd-session").first().click();
  const row = page.locator(".kd-sidebar .kd-session", { hasText: "Round refunds in 2.4" });
  const box = await row.boundingBox();
  if (!box) throw new Error("The row isn't drawn");
  // Where the board has the pointer: inside the row's name.
  await page.mouse.click(97, box.y + 14, { button: "right" });
  await page.getByRole("menuitem", { name: /^Lands on/ }).hover();
  await page.getByRole("menuitemradio", { name: "release/2.4" }).hover();
  const [menu, sub] = await page.locator(".kd-ctx").all();
  expect(await menu?.locator('[role="menuitem"]').count()).toBeGreaterThan(6);
  const fits = (el: Element) => el.scrollWidth <= el.clientWidth;
  expect(await sub?.evaluate(fits)).toBe(true);
  // A submenu's row is in the menu's own type, with one chevron.
  const look = (el: Element) => [getComputedStyle(el).font, getComputedStyle(el).color];
  const lands = page.getByRole("menuitem", { name: /^Lands on/ });
  expect(await lands.evaluate(look)).toEqual(
    await page.getByRole("menuitem", { name: "Pin workspace" }).evaluate(look),
  );
  expect(await lands.evaluate((el) => getComputedStyle(el, "::after").content)).toBe("none");
  const top = (await page.locator(".kd-sidebar-view").boundingBox())?.y ?? 0;
  const shot = await page.screenshot({
    path: resolve(out, "build", `LO-menu-${mode}.png`),
    clip: { x: 0, y: top + 1, ...SIZE },
  });
  await page.getByRole("menuitem", { name: "Another branch…" }).click();
  await page.getByRole("option", { name: "epic/checkout" }).waitFor();
  await page.screenshot({ path: resolve(out, "build", `LO-another-${mode}.png`) });
  const board = readFileSync(resolve(root, "docs", "design", "boards", `LO-menu-${mode}.png`));
  const paired = await browser.newPage({ deviceScaleFactor: 2 });
  await sideBySide(
    paired,
    `LO-menu ${mode}`,
    board,
    shot,
    resolve(out, `LO-menu-${mode}.png`),
    SIZE.width,
    SIZE.height,
  );
  await paired.close();
  await page.close();
});
