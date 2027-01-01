import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import type { Browser } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { SLASH_COMMANDS } from "../../src/renderer/example/slash-commands.js";
import { launch } from "./pages.js";
import { windowReady } from "./window-ready.js";

/**
 * Verifies Home's paperclip Attach button and attached file chip (D12: 1) render cleanly with zero footer overflow
 * and zero serious or critical axe violations in Mocha and Latte, at 1200×800 and 800×800. Then that `/` lists the
 * commands of the Claude Code that starts as you write.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4191, strictPort: false },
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

const data: BridgeData = {
  past: [
    {
      sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21",
      title: "Fix retry",
      cwd: "/Users/me/work/shop-web",
      lastModified: Date.now() - 60_000,
      gitBranch: "main",
      screens: 0,
      decisions: 0,
      repository: "/Users/me/work/shop-web",
      place: null,
    },
  ],
  decisions: "[]",
  waiting: [],
  inbox: { state: "signed-out" },
  diffs: [],
  sessions: [],
  said: {},
};

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("Home file attachments in %s", (mode, colorScheme) => {
  it("shows the paperclip Attach button and chip with no footer overflow or axe issues", async () => {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 800 },
      colorScheme,
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await page.addInitScript(`(${installBridge})(${JSON.stringify(data)})`);
    await page.goto(url);
    await windowReady(page);
    await page.getByRole("button", { name: "Attach files" }).waitFor();
    await page.evaluate('window.moonvane.filePath = (f) => "/Users/me/work/shop-web/" + f.name');
    await page
      .getByLabel("Files to attach")
      .setInputFiles({ name: "checkout-trace.log", mimeType: "text/plain", buffer: Buffer.from("trace line\n") });
    await page.getByText("checkout-trace.log").waitFor();

    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
    const issues = results.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(" ")} ${n.failureSummary ?? ""}`));
    expect(issues).toEqual([]);

    for (const width of [1200, 800]) {
      await page.setViewportSize({ width, height: 800 });
      const overflow = await page.evaluate(() => {
        const foot = document.querySelector(".kd-composer-foot");
        return foot ? foot.scrollWidth > foot.clientWidth : true;
      });
      expect(overflow, `footer overflow at ${width}px`).toBe(false);
      await page.screenshot({ path: resolve(shots, `cs6-home-${width}-${mode}.png`) });
    }
    await page.close();
  }, 60_000);

  it("lists Claude Code's commands for a / typed before it had any, and keeps them when the box is emptied", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme,
      reducedMotion: "reduce",
    });
    await page.addInitScript(
      `(${installBridge})(${JSON.stringify({ ...data, early: "ready", offers: SLASH_COMMANDS })})`,
    );
    await page.goto(url);
    await windowReady(page);
    const box = page.getByRole("textbox", { name: "Message Claude" });
    const names = page.getByRole("listbox", { name: "Slash commands" }).locator(".kd-menu-name");
    await page.getByRole("button", { name: /^When it starts/ }).waitFor();
    await box.pressSequentially("/code");
    expect(await names.count()).toBe(0);
    await expect.poll(() => names.allTextContents()).toEqual(["/code-review"]);
    await page.screenshot({ path: resolve(shots, `home-commands-${mode}.png`) });
    await box.press("Tab");
    expect(await box.inputValue()).toBe("/code-review ");
    await box.fill("");
    await box.pressSequentially("/");
    await expect.poll(() => names.count()).toBe(SLASH_COMMANDS.length);
    // The whole list has to fit in the window, over the box or under it.
    const menu = await page.locator(".kd-menu").boundingBox();
    expect(menu && menu.y >= 0 && menu.y + menu.height <= 900).toBe(true);
    await page.screenshot({ path: resolve(shots, `home-commands-all-${mode}.png`) });
    await page.close();
  }, 60_000);
});
