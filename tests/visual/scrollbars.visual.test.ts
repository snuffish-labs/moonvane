import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { cartHello } from "../../src/renderer/example/cart.js";
import { shell } from "../../src/renderer/example/shell-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { boards, out } from "./compare-boards.js";
import { needsYou } from "./needs-you-data.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/**
 * The app's own scrollbar (DESIGN.md "Scrollbar"), read from the pixels of its lane. The other visual tests hide
 * scrollbars, as Playwright does.
 */
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(import.meta.dirname, "..", "..", "vite.renderer.config.ts"),
    preview: { port: 4797, strictPort: false },
  });
  url = new URL("index.html", server.resolvedUrls?.local[0]).href;
  browser = await chromium.launch({
    ignoreDefaultArgs: ["--hide-scrollbars"],
    // As on a desktop that asks for it: with `contrast: "more"`, Chromium then draws its own scrollbar white, in a frame.
    args: ["--force-high-contrast"],
    ...(process.env.CHROMIUM_PATH && { executablePath: process.env.CHROMIUM_PATH }),
  });
  mkdirSync(resolve(out, "build"), { recursive: true });
}, 60_000);
afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

const LANE = 8;
const earlier = Array.from({ length: 6 }, (_, n) =>
  (needsYou.earlier ?? []).map((asked) => ({ ...asked, id: `${asked.id}-${n}` })),
).flat();

async function opened(data: BridgeData, options: Parameters<Browser["newPage"]>[0]): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", ...options });
  await page.addInitScript(installBridge, withEntries(data));
  await page.goto(url);
  await windowReady(page);
  return page;
}

/** Needs you with a list longer than the window. */
async function longList(options: Parameters<Browser["newPage"]>[0]): Promise<{ page: Page; list: Locator }> {
  const page = await opened({ ...needsYou, earlier }, options);
  await page.keyboard.press("Control+0");
  const list = page.locator(".kd-needs-list");
  await page.locator(".kd-needs-past").first().waitFor();
  return { page, list };
}

/** The colours across the lane at the right of `pane`, `down` from its top; from its bottom when negative. */
async function across(page: Page, pane: Locator, down: number): Promise<string[]> {
  const box = await pane.boundingBox();
  if (!box) throw new Error("The pane isn't in sight");
  const edge = await pane.evaluate((el) => Number.parseFloat(getComputedStyle(el).borderRightWidth));
  const y = Math.round(down < 0 ? box.y + box.height + down : box.y + down);
  const clip = { x: Math.round(box.x + box.width - edge) - LANE, y, width: LANE, height: 1 };
  const png = (await page.screenshot({ clip })).toString("base64");
  return page.evaluate(async (src) => {
    const image = new Image();
    image.src = `data:image/png;base64,${src}`;
    await image.decode();
    const paint = new OffscreenCanvas(image.width, 1).getContext("2d");
    if (!paint) throw new Error("No canvas to read the picture in");
    paint.drawImage(image, 0, 0);
    const { data } = paint.getImageData(0, 0, image.width, 1);
    return Array.from({ length: image.width }, (_, i) => `rgb(${data.slice(4 * i, 4 * i + 3).join(", ")})`);
  }, png);
}

/** What `value` is as a colour where `pane` stands. */
const colour = (pane: Locator, value: string) =>
  pane.evaluate((el, color) => {
    const probe = el.appendChild(document.createElement("i"));
    probe.style.color = color;
    const shown = getComputedStyle(probe).color;
    probe.remove();
    return shown;
  }, value);

/** Puts the window as it is now beside its board, for `npm run compare`'s pictures. */
async function besideBoard(page: Page, name: string): Promise<void> {
  const build = await page.screenshot({ path: resolve(out, "build", `${name}.png`) });
  const sheet = await browser.newPage();
  await sideBySide(sheet, name, readFileSync(resolve(boards, `${name}.png`)), build, resolve(out, `${name}.png`));
  await sheet.close();
}

const line = (ground: string, thumb: string) => [ground, ground, thumb, thumb, thumb, thumb, ground, ground];
const full = (thumb: string) => Array<string>(LANE).fill(thumb);

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("a long list's scrollbar, in %s", (mode, colorScheme) => {
  it("is a thin line that fills its lane under the pointer, and can be dragged by its clear edge", async () => {
    const { page, list } = await longList({ colorScheme });
    const ground = await colour(list, "var(--surface)");
    expect(await across(page, list, 60)).toEqual(line(ground, await colour(list, "var(--line-control)")));
    // Where the system's own has an arrow.
    expect(await across(page, list, -4)).toEqual(full(ground));
    await besideBoard(page, `SL-rest-${mode}`);

    const box = await list.boundingBox();
    if (!box) throw new Error("The list isn't in sight");
    const x = box.x + box.width - 1 - LANE + 0.5;
    await page.mouse.move(x, box.y + 60);
    await expect.poll(() => across(page, list, 60)).toEqual(full(await colour(list, "var(--fg-3)")));
    await besideBoard(page, `SL-pointer-${mode}`);
    await page.mouse.down();
    await page.mouse.move(x, box.y + 160, { steps: 4 });
    await page.mouse.up();
    expect(await list.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
    await page.close();
  });

  it("fills its lane in a lighter or darker colour, without a frame, when the desktop asks for more contrast", async () => {
    const { page, list } = await longList({ colorScheme, contrast: "more" });
    expect(await across(page, list, 60)).toEqual(full(await colour(list, "var(--fg-2)")));
    const box = await list.boundingBox();
    if (!box) throw new Error("The list isn't in sight");
    await page.mouse.move(box.x + box.width - 5, box.y + 60);
    await expect.poll(() => across(page, list, 60)).toEqual(full(await colour(list, "var(--fg)")));
    expect(await across(page, list, -4)).toEqual(full(await colour(list, "var(--surface)")));
    await page.close();
  });

  it("is in the system's own colour with forced colours", async () => {
    const { page, list } = await longList({ colorScheme, forcedColors: "active" });
    expect(await across(page, list, 60)).toEqual(full(await colour(list, "CanvasText")));
    expect(await across(page, list, -4)).toEqual(full(await colour(list, "Canvas")));
    await page.close();
  });
});

const session: SessionInfo = {
  ...{ id: "1", title: "Cart total rounding", cwd: "/Users/me/work/shop-web" },
  ...{ state: "running", startedAt: Date.now() },
};
const alone = (messages = cartHello(Date.now(), false).messages): BridgeData => ({
  ...{ past: [], sessions: [session], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  said: { "1": [{ ...cartHello(Date.now(), false), messages }] },
});

it.each([
  { asks: "nothing", options: {}, thumb: "var(--fg-3)" },
  { asks: "more contrast", options: { contrast: "more" }, thumb: "var(--fg-2)" },
  { asks: "forced colours", options: { forcedColors: "active" }, thumb: "CanvasText" },
] as const)("is stronger on a tinted ground when the desktop asks for $asks", async ({ options, thumb }) => {
  const page = await opened(alone([]), {
    ...{ colorScheme: "dark", viewport: { width: 1440, height: 480 } },
    ...options,
  });
  await page.keyboard.press("Control+1");
  const sky = page.locator(".kd-column[data-empty]");
  await sky.getByText("What’s next").or(sky.getByText("What's next")).waitFor();
  await sky.evaluate((el) => el.scrollTo(0, 0));
  expect((await across(page, sky, 40)).slice(2, 6)).toEqual(Array(4).fill(await colour(sky, thumb)));
  await page.close();
});

it("is the terminal's too, once it holds more than it shows", async () => {
  const text = (lines: number) => Array.from({ length: lines }, (_, i) => `line ${i + 1}`).join("\r\n");
  const open = [
    { doing: "short", text: text(2) },
    { doing: "long", text: text(200) },
  ];
  const page = await opened({ ...alone(), shell: shell({ open }) }, { colorScheme: "dark" });
  await page.keyboard.press("Control+1");
  await page.getByRole("textbox", { name: "Message Claude" }).waitFor();
  await page.keyboard.press("Control+Shift+t");
  const terminal = page.locator(".kd-terminal");
  await terminal.getByText("line 200").waitFor();
  const ground = await colour(terminal, "var(--surface)");
  const thumb = line(ground, await colour(terminal, "var(--line-control)"));
  await expect.poll(() => across(page, terminal, -12)).toEqual(thumb);
  await page.emulateMedia({ contrast: "more" });
  await expect.poll(() => across(page, terminal, -12)).toEqual(full(await colour(terminal, "var(--fg-2)")));
  await page.emulateMedia({ contrast: "no-preference" });
  await page.getByRole("tab", { name: /short/ }).click();
  await terminal.getByText("line 2", { exact: true }).waitFor();
  expect(await across(page, terminal, -12)).toEqual(full(ground));
  await page.close();
});
