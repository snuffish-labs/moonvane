import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge, windowReady } from "./bridge.js";
import { CHANGED, DRAFTS, names, orchard, SPACED, states, VIEWED } from "./file-tree-data.js";
import { sideBySide } from "./side-by-side.js";

/**
 * The file tree's part of `npm run compare`: the FT boards' own files in a session's review and in a pull request's,
 * the review shot at 1440×900 in Mocha and Latte beside its board. The rows are measured too, since the boards hold
 * them to one height and a step in for every folder.
 */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4390, strictPort: false },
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

const FIRST = { session: "CHANGELOG.md", pull: "Clock.cs" };
const REVIEW = { session: "Review changes", pull: "Review !2104" };

type Kind = "session" | "pull";
type Options = { data?: BridgeData; viewed?: string[]; changed?: string[]; motion?: boolean };

/** The storage the drafts are in, and files that change once they have been viewed: in both reviews by their blob. */
function installDrafts({ drafts, changed }: { drafts: Record<string, unknown>; changed: string[] }) {
  for (const [key, value] of Object.entries(drafts)) localStorage.setItem(key, JSON.stringify(value));
  const { review, pulls } = window.moonvane;
  const now = review.diff;
  const isChanged = (path: string) => changed.some((name) => path.endsWith(`/${name}`));
  let reads = 0;
  review.diff = async (...args) => {
    const files = await now(...args);
    return reads++ > 0 ? files : files.map((f) => (isChanged(f.path) ? { ...f, blob: "before" } : f));
  };
  pulls.viewed = async () =>
    (await now("1", "review")).flatMap((f) => (isChanged(f.path) ? [{ path: f.path, blob: "before" }] : []));
}

/** Opens the boards' files in a review that is 1440×900 inside its window, with the boards' files viewed. */
async function open(kind: Kind, mode: "mocha" | "latte", options: Options = {}): Promise<Page> {
  const { data = orchard, viewed = VIEWED, changed = CHANGED, motion = false } = options;
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: mode === "mocha" ? "dark" : "light",
    reducedMotion: motion ? "no-preference" : "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await page.addInitScript(installBridge, data);
  await page.addInitScript(installDrafts, { drafts: DRAFTS, changed });
  await page.goto(url);
  await windowReady(page);
  if (kind === "session") for (const key of ["Meta+1", "Meta+Shift+r"]) await page.keyboard.press(key);
  else {
    await page.keyboard.press("Meta+Shift+p");
    await page.getByRole("button", { name: "Start review" }).click();
  }
  await page.getByRole("navigation", { name: "Changed files" }).getByText("ColdChainImpact.cs").waitFor();
  const box = await page.getByRole("region", { name: REVIEW[kind], exact: true }).boundingBox();
  if (!box) throw new Error("The review isn't shown");
  await page.setViewportSize({ width: 1440 + 1440 - box.width, height: 900 + 900 - box.height });
  for (const name of kind === "session" ? [...viewed, ...changed] : viewed)
    await page
      .getByRole("article")
      .getByRole("checkbox", { name: new RegExp(`^Viewed .*/${name}$`) })
      .click();
  // Another scope and back reads the files again, now with the changed ones.
  if (kind === "session")
    for (const name of ["Whole session", "Since my review"]) {
      await page.getByRole("button", { name }).click();
      await page.getByRole("navigation", { name: "Changed files" }).getByText("ColdChainImpact.cs").waitFor();
    }
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.locator(".kd-review-diffs").evaluate((diffs) => diffs.scrollTo(0, 0));
  // The list goes back to its top with the diffs.
  await page.waitForFunction(() => document.querySelector("li[data-kind=file]")?.hasAttribute("data-here"));
  return page;
}

/** Types into the filter, on its key from the diffs. */
async function filterBy(page: Page, kind: Kind, text: string) {
  await page.getByRole("region", { name: "Diffs" }).press(kind === "session" ? "Meta+p" : "/");
  await page.keyboard.type(text);
}

/** Shoots the review, with the focus where it is only if `focused`, and lays it beside its board. */
async function compare(
  page: Page,
  kind: Kind,
  board: string,
  mode: "mocha" | "latte",
  { name = board, focused = false } = {},
) {
  // The boards have the focus nowhere else, but for the filter's.
  if (!focused) await page.evaluate(() => document.querySelector<HTMLElement>(":focus:not([type=search])")?.blur());
  await page.mouse.move(5, 5);
  const build = await page
    .getByRole("region", { name: REVIEW[kind], exact: true })
    .screenshot({ path: resolve(out, "build", `${name}-${mode}.png`) });
  const mockup = readFileSync(resolve(boards, `${board}-${mode}.png`));
  await sideBySide(page, `${name}, ${mode}`, mockup, build, resolve(out, `${name}-${mode}.png`));
  await page.close();
}

/** Every row's height, and how far in its first slot (the ring or the chevron) stands, less its steps in. */
const measured = (page: Page, step = 12) =>
  page.locator(".kd-tree-row").evaluateAll((rows, step) => {
    const steps = rows.map((row) => {
      const { left, width } = (row.querySelector("svg") as Element).getBoundingClientRect();
      const slot = left + width / 2 - (row.parentElement as Element).getBoundingClientRect().left;
      return slot - step * Number(getComputedStyle(row).getPropertyValue("--depth"));
    });
    return { heights: [...new Set(rows.map((r) => r.getBoundingClientRect().height))], steps: [...new Set(steps)] };
  }, step);

/** The cut names' endings that aren't whole. */
const cutEndings = (page: Page) =>
  page.locator(".kd-cut-end").evaluateAll((ends) =>
    ends.flatMap((end) => {
      const text = document.createRange();
      text.selectNodeContents(end);
      const missing = text.getBoundingClientRect().width - end.getBoundingClientRect().width;
      return missing > 0.05 ? [end.textContent] : [];
    }),
  );

/** How much is left between what shows of each cut name's start, with its ellipsis, and its ending. */
const gaps = (page: Page) =>
  page.locator(".kd-cut-start:has(+ .kd-cut-end)").evaluateAll((starts) =>
    starts.flatMap((start) => {
      const text = document.createRange();
      text.selectNodeContents(start);
      const box = start.getBoundingClientRect();
      if (text.getBoundingClientRect().width <= box.width) return [];
      const pen = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
      pen.font = getComputedStyle(start).font;
      const ellipsis = pen.measureText("…").width;
      const widths = [0];
      // A filter's marks split a name into several texts.
      const texts = document.createTreeWalker(start, NodeFilter.SHOW_TEXT);
      for (let node = texts.nextNode(); node; node = texts.nextNode())
        for (let n = 1; n <= (node.textContent ?? "").length; n++) {
          text.setEnd(node, n);
          widths.push(text.getBoundingClientRect().width + ellipsis);
        }
      return [box.width - Math.max(...widths.filter((width) => width <= box.width))];
    }),
  );

describe("the file tree beside its boards", () => {
  for (const mode of ["mocha", "latte"] as const) {
    it(`shoots FT-session in ${mode}`, async () => {
      const page = await open("session", mode);
      expect(await measured(page)).toEqual({ heights: [22], steps: [18] });
      await compare(page, "session", "FT-session", mode);
    }, 60_000);

    it(`shoots FT-suggested and FT-folders in ${mode}`, async () => {
      const page = await open("pull", mode);
      expect(await measured(page)).toEqual({ heights: [22], steps: [18] });
      await compare(page, "pull", "FT-suggested", mode);
      const folders = await open("pull", mode);
      await folders.getByRole("button", { name: "Folders" }).click();
      await compare(folders, "pull", "FT-folders", mode);
    }, 60_000);

    it(`shoots FT-states in ${mode}`, async () => {
      const five = { data: states, viewed: ["RoomRegistry.cs"], changed: ["UpdatePalletTemplateSubareaEndpoint.cs"] };
      await compare(await open("session", mode, five), "session", "FT-states", mode);
      // Only a pull request has Claude's Spark on a row.
      const pull = await open("pull", mode, five);
      await pull.getByRole("button", { name: "Folders" }).click();
      await compare(pull, "pull", "FT-states", mode, { name: "FT-states-pull" });
    }, 60_000);

    it(`shoots FT-folded in ${mode}, the counts of its folders in line`, async () => {
      const page = await open("session", mode);
      const list = page.getByRole("navigation", { name: "Changed files" });
      await list.getByRole("button", { name: "Fold all", exact: true }).click();
      await list.getByRole("button", { name: "server" }).click();
      // Down from server with Tab: its ring, then src.
      for (const key of ["Tab", "Tab"]) await page.keyboard.press(key);
      const edges = await list
        .locator('[data-kind="folder"] .kd-file-counts')
        .evaluateAll((counts) => counts.map((c) => c.getBoundingClientRect().right));
      expect(edges).toHaveLength(4);
      expect(new Set(edges).size).toBe(1);
      // The marked row keeps its own fill under the pointer, so its --fg-2 text stays at 4.5:1.
      const plain: boolean[] = [];
      for (const name of [/^docs/, /^tests/]) {
        const row = list.getByRole("listitem").filter({ has: page.getByRole("button", { name }) });
        await row.hover();
        plain.push(await row.evaluate((el) => getComputedStyle(el).backgroundColor === "rgba(0, 0, 0, 0)"));
      }
      expect(plain).toEqual([true, false]);
      await compare(page, "session", "FT-folded", mode, { focused: true });
    }, 60_000);

    it(`shoots FT-scrolled in ${mode}, a press on a folder over the list goes to its row`, async () => {
      const page = await open("session", mode);
      const list = page.locator(".kd-review-files-list");
      const over = page.getByRole("navigation", { name: "Folders scrolled away" });
      expect(await over.count()).toBe(0);
      // As the board: the row over DashboardTotals.cs is behind the line.
      await list.evaluate((el) => {
        const rows = [...el.querySelectorAll("li")];
        el.scrollTop = (rows.findIndex((row) => row.dataset.path?.endsWith("/DashboardTotals.cs")) - 1) * 22;
      });
      await expect.poll(() => over.innerText()).toBe("server\n›\nsrc\n›\nOrchard.Api\n›\nFeatures");
      const at = await list.evaluate((el) => el.scrollTop);
      // With the mouse itself: a locator's click first scrolls the list to where the line would be unstuck.
      const name = await over.getByRole("button", { name: "Orchard.Api" }).boundingBox();
      await page.mouse.move((name?.x ?? 0) + 5, (name?.y ?? 0) + 5);
      await page.waitForTimeout(50);
      expect(await list.evaluate((el) => el.scrollTop)).toBe(at);
      await page.mouse.down();
      await page.mouse.up();
      await expect.poll(() => over.innerText()).toBe("server\n›\nsrc");
      const row = await page.getByRole("button", { name: "Orchard.Api", exact: true }).boundingBox();
      const line = await over.boundingBox();
      expect(line?.height).toBe(22);
      expect(row?.y).toBeCloseTo((line?.y ?? 0) + 22, 1);
      await list.evaluate((el, top) => el.scrollTo(0, top), at);
      await expect.poll(() => over.innerText()).toContain("Features");
      await compare(page, "session", "FT-scrolled", mode);
    }, 60_000);

    it(`shoots FT-narrow in ${mode}, with nothing between a cut name and its ending`, async () => {
      const page = await open("session", mode);
      const wide = await gaps(page);
      expect(wide.length).toBeGreaterThan(0);
      expect(Math.max(...wide)).toBeLessThan(1);
      const edge = page.getByRole("separator", { name: /file/i });
      await edge.focus();
      for (let width = 300; width > 220; width -= 16) await page.keyboard.press("ArrowLeft");
      await page.waitForTimeout(100);
      expect(await measured(page, 8)).toEqual({ heights: [22], steps: [14] });
      const narrow = await gaps(page);
      expect(narrow.length).toBeGreaterThan(wide.length);
      expect(Math.max(...narrow)).toBeLessThan(1);
      expect(await cutEndings(page)).toEqual([]);
      await compare(page, "session", "FT-narrow", mode);
    }, 60_000);

    it(`shoots FT-filter and FT-no-match in ${mode}`, async () => {
      const page = await open("session", mode);
      await filterBy(page, "session", "harv");
      await page.getByText("16 of 48", { exact: true }).waitFor();
      expect((await measured(page)).heights).toEqual([22]);
      // The marked letters are wider, so a cut name's gap is closed anew when they come and when others take their place.
      for (const typed of ["harv", "endpoint", "harv"]) {
        await page.getByRole("searchbox", { name: "Filter files" }).fill(typed);
        await page.waitForTimeout(100);
        const left = await gaps(page);
        expect(left.length).toBeGreaterThan(0);
        expect(Math.max(...left)).toBeLessThan(1);
        expect(await cutEndings(page)).toEqual([]);
      }
      await compare(page, "session", "FT-filter", mode);
      const none = await open("session", mode);
      await filterBy(none, "session", "zzzz");
      await none.getByRole("button", { name: "Clear filter" }).waitFor();
      await compare(none, "session", "FT-no-match", mode);
    }, 60_000);
  }

  it("shows the row the focus or the mark goes to under the line over the list, not behind it", async () => {
    const page = await open("session", "mocha");
    const list = page.locator(".kd-review-files-list");
    const row = page.locator('li[data-path$="/DashboardTotals.cs"]');
    const line = page.getByRole("navigation", { name: "Folders scrolled away" });
    const behind = async () => {
      await list.evaluate((el) => {
        const rows = [...el.querySelectorAll("li")];
        el.scrollTop = rows.findIndex((li) => li.dataset.path?.endsWith("/DashboardTotals.cs")) * 22;
      });
      await line.waitFor();
      expect(await under()).toBeLessThan(5);
    };
    const under = async () => ((await row.boundingBox())?.y ?? 0) - ((await list.boundingBox())?.y ?? 0);
    await behind();
    await row.locator(".kd-file-go").focus();
    await expect.poll(under).toBeGreaterThanOrEqual(22);
    await behind();
    await page.getByRole("article", { name: /\/DashboardTotals\.cs$/ }).focus();
    await page.locator('li[data-here][data-path$="/DashboardTotals.cs"]').waitFor();
    // With the row over it whole, and no edge of the one the line covers.
    await expect.poll(under).toBeCloseTo(44, 0);
    // In a list with room for little more than the line and one row, from above and from below.
    await list.evaluate((el) => {
      el.style.flex = "0 0 50px";
    });
    for (const from of [0, 9999]) {
      await page.getByRole("article").first().focus();
      await page.locator('li[data-here][data-path$="/DashboardTotals.cs"]').waitFor({ state: "detached" });
      await list.evaluate((el, top) => el.scrollTo(0, top), from);
      await page.getByRole("article", { name: /\/DashboardTotals\.cs$/ }).focus();
      await page.locator('li[data-here][data-path$="/DashboardTotals.cs"]').waitFor();
      await expect.poll(under).toBeGreaterThanOrEqual(22);
      expect(await under()).toBeLessThanOrEqual(28);
    }
    await page.close();
  }, 60_000);

  it("keeps a space where a name is cut, and hides an old name that has no room", async () => {
    const page = await open("session", "mocha", { data: names, viewed: [], changed: [] });
    const rows = page.locator(".kd-file");
    // As wide as the name in one piece.
    const widths = await page.locator(`.kd-cut-name[aria-label="${SPACED.slice("docs/".length)}"]`).evaluate((name) => {
      const whole = name.cloneNode() as HTMLElement;
      whole.textContent = name.getAttribute("aria-label");
      whole.style.cssText = "position: absolute; max-width: none";
      name.parentElement?.append(whole);
      const both = [name, whole].map((el) => el.getBoundingClientRect().width);
      whole.remove();
      return both;
    });
    expect(widths[0]).toBeCloseTo(widths[1] ?? 0, 0);
    // The old name stands on a second line, which the name's box, one line tall, doesn't show.
    const renamed = rows.filter({ hasText: "OldSubarea.cs" });
    const { box, from } = await renamed.evaluate((row) => ({
      box: row.querySelector(".kd-cut")?.getBoundingClientRect().toJSON(),
      from: row.querySelector(".kd-file-from")?.getBoundingClientRect().toJSON(),
    }));
    expect(box.height).toBeLessThan(18);
    expect(from.top).toBeGreaterThanOrEqual(box.bottom - 0.1);
    await page.close();
  }, 60_000);

  it("leaves the filter for the review with a second Esc", async () => {
    const page = await open("pull", "mocha");
    await filterBy(page, "pull", "harv");
    const at = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
    await page.keyboard.press("Escape");
    expect(await at()).toBe("Filter files");
    expect(await page.getByRole("searchbox", { name: "Filter files" }).inputValue()).toBe("");
    await page.keyboard.press("Escape");
    expect(await at()).toBe("Review !2104");
    await page.close();
  }, 60_000);
});

const scrollDiffs = (page: Page, top: number) =>
  page.locator(".kd-review-diffs").evaluate((diffs, y) => diffs.scrollTo(0, y), top);

/** Where the marked row is in the list, how far the list is scrolled, and how far the mark is from the row. */
const marked = (page: Page) =>
  page.locator("li[data-here]").evaluate((row) => {
    const rows = row.parentElement as HTMLElement;
    const list = rows.parentElement as HTMLElement;
    const [at, box] = [row.getBoundingClientRect(), list.getBoundingClientRect()];
    const mark = getComputedStyle(rows, "::before");
    const top = rows.getBoundingClientRect().top + Number.parseFloat(mark.top) + new DOMMatrix(mark.transform).m42;
    return {
      name: row.querySelector(".kd-cut-name, .kd-tree-name")?.textContent,
      inSight: at.top >= box.top && at.bottom <= box.bottom,
      scrolled: list.scrollTop,
      off: [top - at.top, Number.parseFloat(mark.height) - at.height, Number.parseFloat(mark.width) - at.width],
    };
  });

/** The least contrast of the marked row's words with its fill. */
const contrast = (page: Page) =>
  page.locator("li[data-here]").evaluate((row) => {
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
    const light = (colour: string) => {
      if (!canvas) throw new Error("No canvas");
      canvas.fillStyle = colour;
      canvas.fillRect(0, 0, 1, 1);
      const [r = 0, g = 0, b = 0] = [...canvas.getImageData(0, 0, 1, 1).data].map((v) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const fill = light(getComputedStyle(row.parentElement as Element, "::before").backgroundColor);
    const words = [...row.querySelectorAll("span")].filter((el) => el.childElementCount === 0 && el.textContent);
    return Math.min(
      ...words.map((el) => {
        const [a, b] = [fill, light(getComputedStyle(el).color)].sort((x, y) => y - x) as [number, number];
        return (a + 0.05) / (b + 0.05);
      }),
    );
  });

/** The time the mark's glide takes as the diffs go to `top`; null when it has got to another row without one. */
const glide = (page: Page, top: number) =>
  page.locator(".kd-tree").evaluate(async (rows, y) => {
    const began = new Promise<unknown>((run) => {
      const time = () => rows.getAnimations({ subtree: true }).find((a) => a instanceof CSSTransition)?.effect;
      rows.addEventListener("transitionrun", () => run(time()?.getTiming().duration), { once: true });
    });
    const here = () => (rows as HTMLElement).style.getPropertyValue("--here");
    const was = here();
    document.querySelector(".kd-review-diffs")?.scrollTo(0, y);
    while (here() === was) await new Promise(requestAnimationFrame);
    return Promise.race([began, new Promise((still) => setTimeout(() => still(null), 500))]);
  }, top);

describe("the mark on the file in view", () => {
  for (const kind of ["session", "pull"] as const) {
    it(`lies on its row, and the list follows it, in a ${kind}'s review`, async () => {
      const page = await open(kind, "latte");
      expect(await marked(page)).toEqual({ name: FIRST[kind], inSight: true, scrolled: 0, off: [0, 0, 0] });
      expect(await contrast(page)).toBeGreaterThanOrEqual(4.5);
      expect(await glide(page, 12_000)).toBeNull();
      const far = await marked(page);
      expect(far).toMatchObject({ inSight: true, off: [0, 0, 0] });
      expect(far.name).not.toBe(FIRST[kind]);
      // A list you scroll yourself stays there, until the diffs move to another file.
      await page.locator(".kd-review-files-list").evaluate((list) => list.scrollTo(0, 0));
      await scrollDiffs(page, 12_001);
      await page.waitForTimeout(100);
      expect((await marked(page)).scrolled).toBe(0);
      await scrollDiffs(page, 0);
      await expect.poll(() => marked(page)).toEqual({ name: FIRST[kind], inSight: true, scrolled: 0, off: [0, 0, 0] });
      await page.close();
    });
  }

  it("glides from row to row, and the list with it", async () => {
    const page = await open("session", "mocha", { motion: true });
    expect(await glide(page, 12_000)).toBe(200);
    await expect.poll(() => marked(page)).toMatchObject({ inSight: true, off: [0, 0, 0] });
    await page.close();
  });

  it("follows the diffs in a narrow window, where they scroll under the list", async () => {
    const page = await open("session", "mocha");
    await page.setViewportSize({ width: 900, height: 900 });
    await scrollDiffs(page, 12_000);
    await expect.poll(async () => (await marked(page)).name).not.toBe(FIRST.session);
    expect(await marked(page)).toMatchObject({ inSight: true, off: [0, 0, 0] });
    await page.close();
  });

  it("opens the Files panel of a narrow pull request review without a read on the file in view", async () => {
    // Without a read there is no switch over the list, so its first row is the panel's first button.
    const { inbox } = orchard;
    if (inbox.state !== "synced") throw new Error("The boards' example has no inbox");
    const data = { ...orchard, inbox: { ...inbox, pulls: inbox.pulls.map((p) => ({ ...p, firstRead: null })) } };
    const page = await open("pull", "mocha", { data });
    await page.setViewportSize({ width: 900, height: 900 });
    await scrollDiffs(page, 12_000);
    await page
      .getByRole("button", { name: /^Files/ })
      .last()
      .click();
    await expect.poll(() => marked(page)).toMatchObject({ inSight: true, off: [0, 0, 0] });
    expect((await marked(page)).scrolled).toBeGreaterThan(0);
    await page.close();
  });

  it("is in sight again once a filter without it is cleared", async () => {
    const page = await open("session", "mocha");
    const filter = page.getByRole("searchbox", { name: "Filter files" });
    await filter.fill("CHANGELOG");
    await scrollDiffs(page, 12_000);
    await expect.poll(() => page.locator("li[data-here]").count()).toBe(0);
    await filter.fill("");
    expect(await marked(page)).toMatchObject({ inSight: true, off: [0, 0, 0] });
    await page.close();
  });

  it("opens the list on the file in view when the order of the files is switched", async () => {
    const page = await open("pull", "mocha");
    await scrollDiffs(page, 6000);
    await page.locator("li[data-here]", { hasText: "RoomFullException.cs" }).waitFor();
    await page.getByRole("button", { name: "Folders" }).click();
    await expect.poll(() => marked(page)).toMatchObject({ name: "RoomFullException.cs", inSight: true });
    await page.close();
  });
});
