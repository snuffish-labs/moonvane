import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Opens the built component gallery (`npm run gallery`) in Chromium at 1440×900, saves a screenshot of each mode to
 * dist/screenshots, and runs axe over the page. CI sets CHROMIUM_PATH to the runner's Chrome.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let page: Page;

beforeAll(async () => {
  server = await preview({ configFile: resolve(root, "vite.config.ts"), preview: { port: 4173, strictPort: false } });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error("vite preview printed no local URL");
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  // Reduced motion holds the spinners still, so screenshots and contrast are the same on every run.
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await page.goto(url);
  await page.evaluate("document.fonts.ready");
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

describe("the component gallery", () => {
  it.each(["mocha", "latte"])("has a screenshot in %s", async (mode) => {
    const theme = page.locator(`[data-theme="${mode}"]`);
    expect(await theme.count()).toBe(1);
    await theme.screenshot({ path: resolve(shots, `gallery-${mode}.png`) });
  });

  it("lists the slash commands that match what's typed, prefix matches first", async () => {
    const box = page.locator('[data-theme="mocha"] .kd-composer-box:not(.kd-home *)').first();
    await box.fill("/re");
    const menu = page.getByRole("listbox", { name: "Slash commands" });
    expect(await menu.getByRole("option").allTextContents()).toEqual([
      "/reviewReview the current diff",
      "/code-review[effort] [target]Review a pull request for bugs",
    ]);
    await page.screenshot({ path: resolve(shots, "slash-menu.png") });
    await box.press("Escape");
    await box.fill("");
  });

  it("completes a slash command in the middle of a message, and leaves the words around it", async () => {
    const box = page.locator('[data-theme="mocha"] .kd-composer-box:not(.kd-home *)').first();
    const menu = page.getByRole("listbox", { name: "Slash commands" });
    const names = menu.locator(".kd-menu-name");
    await box.fill("");
    await box.pressSequentially("test /cr");
    expect(await names.allTextContents()).toEqual(["/code-review"]);
    await page.screenshot({ path: resolve(shots, "slash-menu-mid-message.png") });
    await box.press("Tab");
    expect(await box.inputValue()).toBe("test /code-review ");

    await box.fill("Run  on the cart");
    for (let i = 0; i < " on the cart".length; i++) await box.press("ArrowLeft");
    await box.pressSequentially("/cr");
    await box.press("Enter");
    expect(await box.inputValue()).toMatch(/^Run \/code-review +on the cart$/);

    // A new line starts a word too; a slash inside one, and a path, don't list commands.
    await box.fill("First\n/cr");
    await expect.poll(() => names.allTextContents()).toEqual(["/code-review"]);
    for (const text of ["and/cr", "src/code-review", "see /code/review"]) {
      await box.fill("");
      await box.pressSequentially(text);
      await expect.poll(() => menu.count()).toBe(0);
    }
    await box.fill("");
  });

  it("lists no slash commands for a path in a shell line", async () => {
    const box = page.locator('[data-theme="mocha"] .kd-composer-box:not(.kd-home *)').first();
    const menu = page.getByRole("listbox", { name: "Slash commands" });
    await box.fill("");
    await box.pressSequentially("x /re");
    await menu.waitFor();
    await box.fill("");
    await box.pressSequentially("!ls /re");
    await expect.poll(() => menu.count()).toBe(0);
    await box.fill("");
  });

  it("keeps Escape and Enter as they are for a path, in a ``` block and for a new line", async () => {
    const box = page.locator('[data-theme="mocha"] .kd-composer-box:not(.kd-home *)').first();
    const menu = page.getByRole("listbox", { name: "Slash commands" });
    // Escape reaches the window, which leaves the box, only when nothing took it.
    await box.evaluate((el) => {
      window.addEventListener("keydown", (e) => {
        if (e.key === "Escape") el.dataset.escapeTaken = String(e.defaultPrevented);
      });
    });
    const escapeTaken = async (text: string) => {
      await box.fill("");
      await box.pressSequentially(text);
      await box.press("Escape");
      return box.getAttribute("data-escape-taken");
    };
    expect(await escapeTaken("look in /re")).toBe("true");
    const free = await escapeTaken("look in it");
    expect(await escapeTaken("look in /tmp/foo")).toBe(free);

    await box.fill("");
    await box.pressSequentially("look at /re");
    await menu.waitFor();
    await box.press("Control+Enter");
    expect(await box.inputValue()).toBe("look at /re\n");
    await expect.poll(() => menu.count()).toBe(0);

    await box.fill("```\n");
    await box.pressSequentially("ls /re");
    await expect.poll(() => menu.count()).toBe(0);
    await box.press("Enter");
    expect(await box.inputValue()).toBe("```\nls /re\n");
    await box.fill("");
  });

  // Issue 377: ↑ and ↓ past the rows that fit left the highlight off screen, or on a row the menu never drew.
  it.each(["mocha", "latte"])(
    "lists every slash command, and shows the highlighted one in full as ↓ and the pointer move, in %s",
    async (mode) => {
      const box = page.locator(`[data-theme="${mode}"] .kd-composer-box:not(.kd-home *)`).first();
      await box.fill("/");
      const menu = page.getByRole("listbox", { name: "Slash commands" });
      const picked = page.locator(".kd-menu-whole[data-picked]");
      const names = await menu.locator(".kd-menu-name").allTextContents();
      expect(names).toHaveLength(13);
      const height = (await page.locator(".kd-menu").boundingBox())?.height;
      for (let i = 1; i < names.length; i++) {
        await box.press("ArrowDown");
        expect(await highlighted(menu, "[data-highlighted]")).toEqual({ text: names[i], inSight: true });
        await expect.poll(() => picked.locator(".kd-menu-picked-name").textContent()).toBe(names[i]);
      }
      expect(await picked.locator(".kd-menu-picked-hint").textContent()).toBe("[path] [--fix]");
      const says = picked.getByText(/^Finds every place .* when accounting reports a difference\.$/);
      expect(await cut(says)).toBe(false);
      expect(await cut(picked)).toBe(false);
      await page.screenshot({ path: resolve(shots, `slash-menu-${mode}.png`) });
      await box.press("ArrowDown");
      expect(await highlighted(menu, "[data-highlighted]")).toEqual({ text: names[0], inSight: true });
      await expect.poll(() => picked.locator(".kd-menu-picked-name").textContent()).toBe(names[0]);
      await menu.getByRole("option").nth(2).hover();
      await expect.poll(() => picked.locator(".kd-menu-picked-name").textContent()).toBe(names[2]);
      // The menu stands on the box, so if a long description made it taller, the rows would move under the pointer.
      expect((await page.locator(".kd-menu").boundingBox())?.height).toBe(height);
      // The menu lists and steps through the fuzzy matches alone, so /cr finds code-review (issue 363).
      await box.fill("/cr");
      expect(await highlighted(menu, "[data-highlighted]")).toEqual({ text: "/code-review", inSight: true });
      await box.press("Escape");
      await box.fill("");
    },
  );

  // The menu stands on the box, so a height that followed the highlight would move the rows under the pointer.
  it.each(["mocha", "latte"])("shrinks for a short list and holds still as ↓ moves through it, in %s", async (mode) => {
    const box = page.locator(`[data-theme="${mode}"] .kd-composer-box:not(.kd-home *)`).first();
    const menu = page.locator(".kd-menu");
    const place = async () => {
      const [at, under] = [await menu.boundingBox(), await box.boundingBox()];
      if (!at || !under) throw new Error("no menu over the box");
      return { height: Math.round(at.height), over: Math.round(under.y - at.y - at.height) };
    };
    // Low in the window, wherever the page's chats left it: with no room over the box the whole list opens under it.
    await box.evaluate((el) => el.scrollIntoView({ block: "end" }));
    await box.fill("/");
    const all = await place();
    expect(all.height).toBe(260);
    // Three short names, and among them the command with the most to say.
    await box.fill("/r");
    const picked = page.locator(".kd-menu-whole[data-picked]");
    const names = await menu.locator(".kd-menu-name").allTextContents();
    expect(names).toEqual(["/review", "/code-review", "/find-rounding"]);
    await expect.poll(async () => (await place()).height).toBeLessThan(200);
    const some = await place();
    expect(some.over).toBe(all.over);
    for (const name of names) {
      await expect.poll(() => picked.locator(".kd-menu-picked-name").textContent()).toBe(name);
      expect(await cut(picked)).toBe(false);
      expect(await place()).toEqual(some);
      await box.press("ArrowDown");
    }
    await page.screenshot({ path: resolve(shots, `slash-menu-short-${mode}.png`) });
    await box.fill("/doctor");
    await expect.poll(async () => (await place()).height).toBeLessThan(some.height);
    expect((await place()).over).toBe(all.over);
    await box.press("Escape");
    await box.fill("");
  });

  it.each(["mocha", "latte"])("lists every slash command in one column in a narrow chat, in %s", async (mode) => {
    const composer = page.locator(`[data-theme="${mode}"] .kd-composer:not(.kd-home *)`).first();
    const box = composer.locator(".kd-composer-box");
    // As narrow as a chat gets beside the stage (--chat-min).
    await composer.evaluate((el) => el.setAttribute("style", "width: 280px"));
    await box.fill("/");
    const menu = page.getByRole("listbox", { name: "Slash commands" });
    const names = await menu.locator(".kd-menu-name").allTextContents();
    expect(names).toHaveLength(13);
    for (let i = 1; i < names.length; i++) {
      await box.press("ArrowDown");
      expect(await highlighted(menu, "[data-highlighted]")).toEqual({ text: names[i], inSight: true });
    }
    await page.screenshot({ path: resolve(shots, `slash-menu-narrow-${mode}.png`) });
    expect(await page.locator(".kd-menu-picked").isVisible()).toBe(false);
    // Each row says what its command does again, and none is wider than the list.
    expect((await menu.getByText("Free up context").boundingBox())?.width).toBeGreaterThan(50);
    expect(await menu.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(false);
    await box.press("ArrowDown");
    expect(await highlighted(menu, "[data-highlighted]")).toEqual({ text: names[0], inSight: true });
    await box.press("Escape");
    await box.fill("");
    await composer.evaluate((el) => el.removeAttribute("style"));
  });

  it("keeps the : line's picked row in sight as ↓ and ↑ move past the rows that fit", async () => {
    // Each gallery window opens its line on :, and the one that keeps focus stays open.
    await page.locator(".kd-window-main").first().focus();
    await page.keyboard.press(":");
    const line = page.getByRole("combobox", { name: "Command" });
    const list = page.getByRole("listbox", { name: "Commands" });
    const names = await list.locator(".kd-cmd-name").allTextContents();
    expect(names.length).toBeGreaterThan(12);
    for (let i = 1; i < names.length; i++) {
      await line.press("ArrowDown");
      expect(await highlighted(list, '[aria-selected="true"]')).toEqual({ text: names[i], inSight: true });
    }
    await page.screenshot({ path: resolve(shots, "command-line.png") });
    await line.press("ArrowUp");
    expect(await highlighted(list, '[aria-selected="true"]')).toEqual({ text: names.at(-2), inSight: true });
    await line.press("Escape");
    // A key and a look per command: 1.5 s on a fast machine, and over the 5 s default on a slow CI machine.
  }, 30_000);

  it("has no serious or critical axe issues in either mode", async () => {
    await page.addScriptTag({ content: axe.source });
    // A string script: tests typecheck without the DOM lib's window.axe.
    const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
    const issues = results.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(" ")} ${n.failureSummary ?? ""}`));
    expect(issues).toEqual([]);
  }, 30_000);
});

/** Whether some of what stands in it is cut off or has to be scrolled to. */
const cut = (part: Locator) =>
  part.evaluate((el) => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight);

/** The highlighted row's name, and whether all of it shows inside its scrolling list. */
async function highlighted(list: Locator, selector: string) {
  const row = list.locator(selector);
  if ((await row.count()) !== 1) return { text: null, inSight: false };
  const [box, at] = await Promise.all([list.boundingBox(), row.boundingBox()]);
  const inSight = !!box && !!at && at.y >= box.y - 0.5 && at.y + at.height <= box.y + box.height + 0.5;
  const text = await row.locator(".kd-menu-name, .kd-cmd-name").textContent();
  return { text, inSight };
}
