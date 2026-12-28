import { resolve } from "node:path";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { pastInPlaces } from "./place-data.js";
import { windowReady } from "./window-ready.js";

/** The menu that opens from the title bar, which moves the window: a press the system takes for that never gets here. */
const root = resolve(import.meta.dirname, "..", "..");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4197, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

// Playwright's mouse goes past the system, so it clicks a drag region too. The style is what the system reads.
it("lets the mouse pick in the menu of places, though the bar it hangs in moves the window", async () => {
  const data: BridgeData = {
    ...{ sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
    ...pastInPlaces(Date.now()),
  };
  const page = await browser.newPage({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" });
  page.setDefaultTimeout(10_000);
  await page.addInitScript(installBridge, data);
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+y");
  await page.getByRole("button", { name: "Show: Everywhere" }).click();
  const region = (selector: string) =>
    page.evaluate<string>(`getComputedStyle(document.querySelector(${JSON.stringify(selector)})).webkitAppRegion`);
  await page.getByRole("menuitemradio", { name: "atlas" }).waitFor();
  expect(await region(".kd-titlebar")).toBe("drag");
  expect(await region("[role=menuitemradio]")).toBe("no-drag");
  await page.close();
});
