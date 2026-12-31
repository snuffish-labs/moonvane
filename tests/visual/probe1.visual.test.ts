import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Browser, Locator, Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import {
  CHANGED,
  DRAFTS,
  missed,
  names,
  orchard,
  reading,
  SPACED,
  states,
  tall,
  VIEWED,
} from "../../src/renderer/example/file-tree-data.js";
import { drawn } from "./drawn.js";
import { launch } from "./pages.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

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
  browser = await launch();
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

/**
 * The storage the drafts and the session's viewed files are in, and the pull request's viewed files as main keeps them.
 * `viewed` has the blob each file had then, so the `changed` ones are of another. Marked here and not with their boxes,
 * which took half the time of each test; `tests/renderer/review/review-view.test.tsx` presses those.
 */
function installDrafts({ drafts, viewed }: { drafts: Record<string, unknown>; viewed: [string, string][] }) {
  for (const [key, value] of Object.entries(drafts)) localStorage.setItem(key, JSON.stringify(value));
  localStorage.setItem("moonvane.reviewViewed", JSON.stringify([{ link: "link-1", files: viewed }]));
  window.moonvane.pulls.viewed = async () => viewed.map(([path, blob]) => ({ path, blob }));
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
  const files = data.diffs ?? [];
  const named = (names: string[]) => files.filter((f) => names.some((name) => f.path.endsWith(`/${name}`)));
  const marks = [
    ...named(viewed).map((f): [string, string] => [f.path, f.blob ?? ""]),
    ...named(changed).map((f): [string, string] => [f.path, "before"]),
  ];
  await page.addInitScript(installBridge, data);
  await page.addInitScript(() => {
    const t: unknown[] = ((window as any).tops = []);
    const now = () => Math.round(performance.now());
    addEventListener("scroll", (e) => { const d = e.target as HTMLElement; if (d.className) t.push([now(), d.className, d.scrollTop, d.scrollHeight, d.clientHeight]); }, true);
    addEventListener("focusin", (e) => t.push([now(), "focus", (e.target as HTMLElement).className]), true);
    addEventListener("error", (e) => t.push([now(), "error", e.message]));
    let was: Element | null = null;
    new MutationObserver(() => {
      const d = document.querySelector(".kd-review-diffs");
      if (d !== was) { t.push([now(), "drawn", !!d]); was = d; }
      const h = document.querySelector(".kd-tree-row[data-here]")?.textContent;
      if (h !== (window as any).h) { (window as any).h = h; t.push([now(), "here", h, d?.scrollTop, d?.scrollHeight]); }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-here"] });
  });
  await page.addInitScript(installDrafts, { drafts: DRAFTS, viewed: marks });
  await page.goto(url);
  await windowReady(page);
  if (kind === "session") for (const key of ["Meta+1", "Meta+Shift+r"]) await page.keyboard.press(key);
  else {
    await page.keyboard.press("Meta+Shift+p");
    await page.getByRole("button", { name: "Start review" }).click();
    await page.getByRole("tab", { name: /^Files/ }).click();
  }
  await page.getByRole("navigation", { name: "Changed files" }).getByText("ColdChainImpact.cs").first().waitFor();
  const seen = named(viewed).length;
  await expect
    .poll(() => page.getByRole("progressbar", { name: "Files viewed" }).getAttribute("value"))
    .toBe(`${seen}`);
  const box = await page.getByRole("region", { name: REVIEW[kind], exact: true }).boundingBox();
  if (!box) throw new Error("The review isn't shown");
  await page.setViewportSize({ width: 1440 + 1440 - box.width, height: 900 + 900 - box.height });
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.locator(".kd-review-diffs").evaluate((diffs) => diffs.scrollTo(0, 0));
  // The list goes back to its top with the diffs.
  await page.waitForFunction(() => document.querySelector(".kd-tree-row[data-kind=file]")?.hasAttribute("data-here"));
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

describe.skip("the file tree beside its boards", () => {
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
      await folders
        .locator(".kd-tree-row", { hasText: /^Clock\.cs/ })
        .locator(".kd-file-go")
        .click();
      await compare(folders, "pull", "FT-folders", mode);
    }, 60_000);

    it(`shoots FT-missed and FT-reading, then what the foot opens as FT-read and FT-read-so-far, in ${mode}`, async () => {
      for (const [board, data] of [
        ["FT-missed", missed],
        ["FT-reading", reading],
        ["FT-read", missed],
        ["FT-read-so-far", reading],
      ] as const) {
        const page = await open("pull", mode, { data });
        const list = page.getByRole("navigation", { name: "Changed files" });
        await list.getByText("The room screens").click();
        await list
          .locator(".kd-tree-row", { hasText: /^HarvestRow\.tsx/ })
          .locator(".kd-file-go")
          .click();
        await list.locator(".kd-tree-row[data-here]", { hasText: "HarvestRow.tsx" }).waitFor();
        expect(await measured(page)).toMatchObject({ heights: [22] });
        if (board.startsWith("FT-read") && board !== "FT-reading") {
          await page.getByRole("button", { name: /^Claude (has )?read / }).click();
          await page.getByRole("dialog", { name: /^What Claude/ }).waitFor();
        }
        await compare(page, "pull", board, mode);
      }
    }, 90_000);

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
      await page.keyboard.press("ArrowDown");
      const edges = await list
        .locator('[data-kind="folder"] .kd-file-counts')
        .evaluateAll((counts) => counts.map((c) => c.getBoundingClientRect().right));
      expect(edges).toHaveLength(4);
      expect(new Set(edges).size).toBe(1);
      // The marked row keeps its own fill under the pointer, so its --fg-2 text stays at 4.5:1.
      const plain: boolean[] = [];
      for (const name of [/^docs/, /^tests/]) {
        const row = list.getByRole("treeitem").filter({ has: page.getByRole("button", { name }) });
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
        const rows = [...el.querySelectorAll(".kd-tree-row")];
        el.scrollTop = (rows.findIndex((row) => row.textContent?.startsWith("DashboardTotals.cs")) - 1) * 22;
      });
      await expect.poll(() => over.innerText()).toBe("server\n›\nsrc\n›\nOrchard.Api\n›\nFeatures");
      const at = await list.evaluate((el) => el.scrollTop);
      // With the mouse itself: a locator's click first scrolls the list to where the line would be unstuck.
      const name = await over.getByRole("button", { name: "Orchard.Api" }).boundingBox();
      await page.mouse.move((name?.x ?? 0) + 5, (name?.y ?? 0) + 5);
      await drawn(page);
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
      await drawn(page);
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
        await drawn(page);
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
    const row = page.getByRole("treeitem", { name: /^DashboardTotals\.cs/ });
    const line = page.getByRole("navigation", { name: "Folders scrolled away" });
    const behind = async () => {
      await list.evaluate((el) => {
        const rows = [...el.querySelectorAll(".kd-tree-row")];
        el.scrollTop = rows.findIndex((row) => row.textContent?.startsWith("DashboardTotals.cs")) * 22;
      });
      await line.waitFor();
      expect(await under()).toBeLessThan(5);
    };
    const under = async () => ((await row.boundingBox())?.y ?? 0) - ((await list.boundingBox())?.y ?? 0);
    await behind();
    await row.focus();
    await expect.poll(under).toBeGreaterThanOrEqual(22);
    await behind();
    await page.getByRole("article", { name: /\/DashboardTotals\.cs$/ }).focus();
    await page.locator(".kd-tree-row[data-here]", { hasText: "DashboardTotals.cs" }).waitFor();
    // With the row over it whole, and no edge of the one the line covers.
    await expect.poll(under).toBeCloseTo(44, 0);
    // In a list with room for little more than the line and one row, from above and from below.
    await list.evaluate((el) => {
      el.style.flex = "0 0 50px";
    });
    for (const from of [0, 9999]) {
      await page.getByRole("article").first().focus();
      await page.locator(".kd-tree-row[data-here]", { hasText: "DashboardTotals.cs" }).waitFor({ state: "detached" });
      await list.evaluate((el, top) => el.scrollTo(0, top), from);
      await page.getByRole("article", { name: /\/DashboardTotals\.cs$/ }).focus();
      await page.locator(".kd-tree-row[data-here]", { hasText: "DashboardTotals.cs" }).waitFor();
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

  it("reads a chapter alone from where you are in it, and goes to its row with ⇧C", async () => {
    const page = await open("pull", "mocha");
    const rail = page.getByRole("complementary", { name: "Context" });
    const top = () =>
      page.getByRole("article", { name: /Harvest\.cs$/ }).evaluate((file) => file.getBoundingClientRect().top);
    await page
      .locator(".kd-tree-row", { hasText: /^Harvest\.cs/ })
      .locator(".kd-file-go")
      .click();
    const was = await top();
    await rail.getByRole("button", { name: "Read this chapter" }).click();
    expect(await page.locator(".kd-review-file").count()).toBe(18);
    expect(await top()).toBeCloseTo(was, 0);
    expect((await marked(page)).name).toBe("Harvest.cs");
    await page.keyboard.press("]");
    await page.keyboard.press("]");
    await rail.getByText("Chapter 2 of 4").waitFor();
    // Another chapter is read from its top.
    expect(await page.locator(".kd-review-diffs").evaluate((diffs) => diffs.scrollTop)).toBe(0);
    await page.keyboard.press("Shift+C");
    // The row takes the focus in a later task than the key's.
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.textContent))
      .toContain("2 · Harvests book a room");
    await page.close();
  }, 60_000);

  it("keeps the chapter over the list in a narrow pull request, whose rows are where the list reckons them", async () => {
    const page = await open("pull", "mocha");
    await page.setViewportSize({ width: 900, height: 900 });
    await scrollDiffs(page, 12_000);
    await page
      .getByRole("button", { name: /^Files/ })
      .last()
      .click();
    const chapter = page.getByRole("region", { name: "This chapter" });
    const over = page.getByRole("navigation", { name: "Folders scrolled away" });
    const list = page.locator(".kd-review-files-list");
    await expect.poll(() => marked(page)).toMatchObject({ inSight: true, off: [0, 0, 0] });
    const place = await chapter.boundingBox();
    const box = await list.boundingBox();
    expect((place?.y ?? 0) + (place?.height ?? 0)).toBeLessThanOrEqual(box?.y ?? 0);
    // Room for ten rows at least.
    expect(box?.height).toBeGreaterThan(220);
    await list.evaluate((el) => {
      el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) / 2 / 22) * 22;
    });
    await over.waitFor();
    expect(await chapter.boundingBox()).toEqual(place);
    /** The names of the rows that hold the first one under the line, outermost first, as the rows themselves say. */
    const holders = () =>
      list.evaluate((el) => {
        const line = el.querySelector(".kd-tree-over")?.getBoundingClientRect().bottom ?? 0;
        const rows = [...el.querySelectorAll<HTMLElement>(".kd-tree-row")];
        const first = rows.findIndex((row) => row.getBoundingClientRect().bottom > line + 1);
        const names: string[] = [];
        let level = Number(rows[first]?.ariaLevel);
        for (const row of rows.slice(0, first).reverse()) {
          if (Number(row.ariaLevel) >= level) continue;
          level = Number(row.ariaLevel);
          names.unshift(row.querySelector(".kd-tree-name, .kd-cut-name")?.textContent ?? "");
        }
        return names;
      });
    const named = () => over.getByRole("button").allInnerTexts();
    // Where half the list falls depends on the height of what is over it, so go on to a row with holders of its own.
    await expect
      .poll(async () => {
        const names = await named();
        if (names.length < 2) await list.evaluate((el) => el.scrollBy(0, 22));
        return names.length;
      })
      .toBeGreaterThan(1);
    expect(await named()).toEqual(await holders());
    // In a short window the chapter gives way, and five rows stay.
    await page.setViewportSize({ width: 900, height: 600 });
    await expect.poll(async () => (await list.boundingBox())?.height).toBeCloseTo(110, 0);
    expect((await chapter.boundingBox())?.height).toBeLessThan((place?.height ?? 0) / 2);
    // ⇧C brings the open chapter back into sight from the foot of the list.
    await list.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await page.keyboard.press("Shift+C");
    const row = page.locator(".kd-tree-row:focus");
    expect(await row.textContent()).toMatch(/^\d · /);
    expect((await row.boundingBox())?.y).toBeGreaterThanOrEqual((await list.boundingBox())?.y ?? 0);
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

/** Where the marked row is in the list, clear of the line over it and of its foot or not, how far the list is scrolled, and how far the mark is from the row. */
const marked = (page: Page) =>
  page.locator(".kd-tree-row[data-here]").evaluate((row) => {
    const rows = row.parentElement as HTMLElement;
    const list = rows.parentElement as HTMLElement;
    const [at, box] = [row.getBoundingClientRect(), list.getBoundingClientRect()];
    const mark = getComputedStyle(rows, "::before");
    const over = list.querySelector(".kd-tree-over")?.getBoundingClientRect().bottom ?? box.top;
    const top = rows.getBoundingClientRect().top + Number.parseFloat(mark.top) + new DOMMatrix(mark.transform).m42;
    return {
      name: row.querySelector(".kd-cut-name, .kd-tree-name")?.textContent,
      inSight: at.top >= over && at.bottom <= box.bottom,
      scrolled: list.scrollTop,
      off: [top - at.top, Number.parseFloat(mark.height) - at.height, Number.parseFloat(mark.width) - at.width],
    };
  });

/** The least contrast of the marked row's words with its fill. */
const contrast = (page: Page) =>
  page.locator(".kd-tree-row[data-here]").evaluate((row) => {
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

describe.skip("the mark on the file in view", () => {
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
      await drawn(page);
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

  it("gets there when rows over it go while the list glides", async () => {
    const page = await open("session", "mocha", { motion: true });
    await page.locator(".kd-review-files-list").evaluate(async (list) => {
      const docs = list.querySelector<HTMLElement>(".kd-tree-head");
      document.querySelector(".kd-review-diffs")?.scrollTo(0, 99_999);
      while (list.scrollTop < 40) await new Promise(requestAnimationFrame);
      docs?.click();
    });
    await expect.poll(() => marked(page)).toMatchObject({ inSight: true, off: [0, 0, 0] });
    await page.close();
  });

  it("follows the diffs in a narrow window, where Files opens the list over them", async () => {
    const page = await open("session", "mocha");
    await page.setViewportSize({ width: 900, height: 900 });
    // Laying out the whole review for the new width can take a busy machine more than the second a poll waits.
    await page.getByRole("navigation", { name: "Changed files" }).waitFor({ state: "detached" });
    await scrollDiffs(page, 12_000);
    await page.getByRole("button", { name: "Files", exact: true }).click();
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
    await expect.poll(() => page.locator(".kd-tree-row[data-here]").count()).toBe(0);
    await filter.fill("");
    expect(await marked(page)).toMatchObject({ inSight: true, off: [0, 0, 0] });
    await page.close();
  });

  it("opens the list on the file in view when the order of the files is switched", async () => {
    const page = await open("pull", "mocha");
    await scrollDiffs(page, 6000);
    await page.locator(".kd-tree-row[data-here]", { hasText: "RoomFullException.cs" }).waitFor();
    await page.getByRole("button", { name: "Folders" }).click();
    await expect.poll(() => marked(page)).toMatchObject({ name: "RoomFullException.cs", inSight: true });
    await page.close();
  });
});

/** The row with the focus: whether the list shows all of it, clear of the line over it, its ring, and how far the diffs are read. */
const keyed = (page: Page) =>
  page.evaluate(async () => {
    // The line over the list answers to the scroll, a frame later.
    for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
    const row = document.activeElement as HTMLElement;
    const list = row.closest(".kd-review-files-list") as HTMLElement;
    const [at, box] = [row.getBoundingClientRect(), list.getBoundingClientRect()];
    const over = list.querySelector(".kd-tree-over")?.getBoundingClientRect().bottom ?? box.top;
    const { outlineWidth, outlineStyle, outlineOffset } = getComputedStyle(row);
    return {
      row: row.getAttribute("role"),
      inSight: at.top >= over && at.bottom <= box.bottom,
      wide: at.width === list.clientWidth,
      ring: [outlineWidth, outlineStyle, outlineOffset].join(" "),
      read: document.querySelector(".kd-review-diffs")?.scrollTop,
    };
  });

/**
 * Where the hint labels in the file list's column stand that aren't on a control outside its rows, and where they should:
 * on each of a row's controls that shows, from the list's top, or the line over it, to its foot.
 */
const hinted = (page: Page) =>
  page.locator(".kd-review-files-list").evaluate((list) => {
    const box = list.getBoundingClientRect();
    const over = list.querySelector(".kd-tree-over")?.getBoundingClientRect().bottom ?? box.top;
    const at = (x: number, y: number) => `${Math.round(x)}, ${Math.round(y)}`;
    const controls = [...document.querySelectorAll("button, input, a")].map((el) => ({
      ofRow: el.closest(".kd-tree-row") !== null,
      ...el.getBoundingClientRect().toJSON(),
    }));
    // The status bar's button moves a little as its mode chip goes from NORMAL to HINTS.
    const isOther = (x: number, y: number) =>
      controls.some((c) => !c.ofRow && Math.abs(c.left - x) < 10 && Math.abs(c.top - y) < 1);
    const labels = [...document.querySelectorAll<HTMLElement>(".kd-hint")]
      .map((label) => ({ x: Number.parseFloat(label.style.left), y: Number.parseFloat(label.style.top) }))
      .filter(({ x, y }) => x >= box.left && x < box.right && !isOther(x, y));
    const inSight = controls.filter((c) => c.ofRow && c.bottom - over >= 0.5 && box.bottom - c.top >= 0.5);
    return {
      labelled: labels.map(({ x, y }) => at(x, y)).sort(),
      inSight: inSight.map((c) => at(c.left, Math.max(c.top, over))).sort(),
    };
  });

/** How many rows the list has, drawn or not. */
const listed = (page: Page) =>
  page.locator(".kd-tree").evaluate((tree) => Number((tree as HTMLElement).style.getPropertyValue("--rows")));

/** Scrolls the list down from its top until `row` is drawn. */
async function scrollTo(page: Page, row: Locator) {
  const list = page.locator(".kd-review-files-list");
  for (let top = 0; (await row.count()) === 0; top += 100) {
    const end = await list.evaluate((el, y) => {
      el.scrollTop = y;
      return el.scrollTop < y;
    }, top);
    await drawn(page);
    if (end && (await row.count()) === 0) throw new Error("The list has no such row");
  }
}

describe.skip("the keys in a file list", () => {
  for (const kind of ["session", "pull"] as const)
    it(`walk the whole list in sight, with the diffs left where they are, in a ${kind}'s review`, async () => {
      const page = await open(kind, "mocha");
      await page.locator(".kd-tree-row[data-here]").focus();
      const seen = { row: "treeitem", inSight: true, wide: true, ring: "2px solid -2px", read: 0 };
      await page.keyboard.press("Home");
      const rows = await listed(page);
      for (let i = 0; i < rows; i++) {
        expect(await keyed(page), `row ${i}`).toEqual(seen);
        await page.keyboard.press("ArrowDown");
      }
      expect(await page.evaluate(() => (document.activeElement as HTMLElement).dataset.at)).toBe(String(rows - 1));
      // Up again, where the line that names the folders scrolled away lies over the list.
      for (let i = rows - 1; i >= 0; i--) {
        expect(await keyed(page), `row ${i}, going up`).toEqual(seen);
        await page.keyboard.press("ArrowUp");
      }
      await page.keyboard.press("End");
      await page.keyboard.press("Home");
      expect(await keyed(page)).toEqual(seen);
      await page.close();
    }, 60_000);

  it("leave the row they go to clear of the line over the list, from the review's keys and the filter's", async () => {
    const page = await open("session", "mocha");
    await page.setViewportSize({ width: 1440, height: 500 });
    const line = page.getByRole("navigation", { name: "Folders scrolled away" });
    await page.getByRole("article").last().focus();
    await expect.poll(async () => (await marked(page)).name).toContain("Generated");
    const files = new Set<string | null | undefined>();
    let lines = 0;
    for (const key of ["[", "]"])
      for (let i = 0; i < 50; i++) {
        await page.keyboard.press(key);
        await drawn(page);
        const at = await marked(page);
        expect(at, `${key} ${i}`).toMatchObject({ inSight: true });
        files.add(at.name);
        lines += await line.count();
      }
    expect(files.size).toBeGreaterThan(40);
    expect(lines).toBeGreaterThan(40);
    await filterBy(page, "session", "o");
    await page.locator(".kd-review-files-list").evaluate((list) => list.scrollTo(0, 9999));
    await line.waitFor();
    await page.keyboard.press("ArrowDown");
    expect(await keyed(page)).toMatchObject({ row: "treeitem", inSight: true });
    await page.close();
  }, 60_000);

  it("keep a chapter in sight as it opens and the one over it folds", async () => {
    const page = await open("pull", "mocha");
    // Low enough for the list to scroll with one chapter open.
    await page.setViewportSize({ width: 1440, height: 560 });
    for (const [name, key] of [
      [/^2 · /, "Enter"],
      [/^3 · /, "ArrowRight"],
    ] as const) {
      const chapter = page.getByRole("treeitem", { name });
      await scrollTo(page, chapter);
      await chapter.focus();
      await page.keyboard.press(key);
      expect(await chapter.getAttribute("aria-expanded")).toBe("true");
      expect(await keyed(page), key).toMatchObject({ row: "treeitem", inSight: true });
    }
    await page.close();
  });

  it("are one stop between the filter and the list's foot, and go on from a click", async () => {
    const page = await open("session", "mocha");
    await page.getByRole("searchbox", { name: "Filter files" }).focus();
    const at = () => page.evaluate(() => document.activeElement?.textContent);
    await page.keyboard.press("Tab");
    expect(await at()).toContain(FIRST.session);
    await page.keyboard.press("Tab");
    expect(await at()).toBe("Hide viewed");
    await page.getByRole("treeitem", { name: "docs", exact: true }).click();
    expect((await keyed(page)).ring).toContain("none");
    await page.keyboard.press("ArrowDown");
    expect(await at()).toBe("server");
    expect((await keyed(page)).ring).toBe("2px solid -2px");
    await page.close();
  });

  it("open a file's menu at its row, and are back on the row after it", async () => {
    const page = await open("session", "mocha");
    const row = page.getByRole("treeitem", { name: new RegExp(FIRST.session) });
    await row.focus();
    await page.keyboard.press("Shift+F10");
    const menu = page.getByRole("menu");
    await menu.waitFor();
    const [at, box] = [await row.boundingBox(), await menu.boundingBox()];
    expect(Math.abs((box?.y ?? 0) - (at?.y ?? 0))).toBeLessThan(60);
    await page.keyboard.press("ArrowDown");
    expect(await menu.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });
    expect(await row.evaluate((el) => el === document.activeElement)).toBe(true);
    await page.close();
  });
});

/**
 * Scrolls the list to `top`, and in the frame that shows it says how many rows are drawn, how much of the list's box
 * none of them covers, and where in it the folder `name` stands.
 */
const drawnAt = (page: Page, top: number | null, name = "") =>
  page.locator(".kd-review-files-list").evaluate(
    async (list, [to, folder]) => {
      if (to !== null) list.scrollTop = to;
      // After the frame's scroll event, before it is painted.
      await new Promise(requestAnimationFrame);
      const box = list.getBoundingClientRect();
      const rows = [...list.querySelectorAll(".kd-tree-row")];
      const covered = rows.reduce((sum, row) => {
        const at = row.getBoundingClientRect();
        return sum + Math.max(0, Math.min(at.bottom, box.bottom) - Math.max(at.top, box.top));
      }, 0);
      const named = rows.find((row) => row.querySelector(".kd-cut-name")?.textContent === folder);
      return {
        count: rows.length,
        bare: box.height - covered,
        y: named && named.getBoundingClientRect().top - box.top,
      };
    },
    [top, name] as const,
  );

describe.skip("a file list ten times as tall as its box", () => {
  it("draws only the rows in sight, in the frame that shows them", async () => {
    const page = await open("session", "mocha", { data: tall, viewed: [], changed: [] });
    expect(await listed(page)).toBeGreaterThan(300);
    for (const top of [0, 150, 700, 3000, 7000, 5123, 200, 99_999]) {
      const { count, bare } = await drawnAt(page, top);
      expect(count, `at ${top}`).toBeLessThan(100);
      // The list has 4px of its own over the first row and under the last.
      expect(bare, `at ${top}`).toBeLessThan(5);
    }
    await page.close();
  }, 60_000);

  it("keeps the focus on a row scrolled away, and the rows in sight in place as it folds", async () => {
    const page = await open("session", "mocha", { data: tall, viewed: [], changed: [] });
    const at = () => page.evaluate(() => (document.activeElement as HTMLElement).dataset.at);
    const first = page.getByRole("treeitem", { name: "area-0" });
    await first.focus();
    await drawnAt(page, 5000);
    expect(await at()).toBe("0");
    await page.keyboard.press("ArrowDown");
    expect(await at()).toBe("1");
    expect(await keyed(page)).toMatchObject({ row: "treeitem", inSight: true });

    await page.keyboard.press("Home");
    // The third folder's row, 200px down the box. The five have as many rows each, and the generated files one.
    const third = 2 * ((await listed(page)) - 1) * (22 / 5);
    const before = await drawnAt(page, third - 200, "area-2");
    expect(before.y).toBeCloseTo(204, 0);
    await page.keyboard.press("ArrowLeft");
    expect(await first.getAttribute("aria-expanded")).toBe("false");
    const after = await drawnAt(page, null, "area-2");
    expect(after.y).toBeCloseTo(before.y ?? Number.NaN, 0);
    expect(after.bare).toBeLessThan(0.5);
    await page.close();
  }, 60_000);

  it("labels only the rows in sight for the hints, not those past its edges or under the line over it", async () => {
    const page = await open("session", "mocha", { data: tall, viewed: [], changed: [] });
    // At its top, where a row is half under the line, where one is wholly, and at its end.
    for (const top of [0, 4 + 22 * 5 + 9, 4 + 22 * 40, 5123, 99_999]) {
      await drawnAt(page, top);
      await page.locator(".kd-review-diffs").focus();
      await page.keyboard.press("f");
      await page.locator(".kd-hint").first().waitFor();
      const { labelled, inSight } = await hinted(page);
      expect(labelled, `at ${top}`).toEqual(inSight);
      expect(inSight.length).toBeGreaterThan(40);
      await page.keyboard.press("Escape");
    }
    await page.close();
  }, 60_000);
});

it("probe", { timeout: 700_000 }, async () => {
  const out: string[] = [browser.version()];
  let runs = 0;
  const end = Date.now() + 400_000;
  const why = (p: Page) => p.locator(".kd-review-diffs").evaluate((d) => [Math.round(performance.now()), d.scrollTop, d.scrollHeight, (window as any).tops, document.querySelector(".kd-tree-row[data-here]")?.textContent, document.querySelector(".kd-review-files-list")?.scrollTop, document.querySelectorAll(".kd-tree-row").length]);
  const one = async (n: number) => {
    for (let i = n; Date.now() < end; i++) {
      const p = await open("pull", "mocha");
      const narrow = i % 2 === 1;
      if (narrow) await p.setViewportSize({ width: 900, height: 900 });
      await scrollDiffs(p, narrow ? 12_000 : 6000);
      const list = p.locator(".kd-review-files-list");
      if (narrow) {
        await p.getByRole("button", { name: /^Files/ }).last().click();
        await expect.poll(() => marked(p)).toMatchObject({ inSight: true, off: [0, 0, 0] });
        await list.evaluate((el) => { el.scrollTop = Math.round((el.scrollHeight - el.clientHeight) / 2 / 22) * 22; });
      }
      const wanted = narrow ? p.getByRole("navigation", { name: "Folders scrolled away" }) : p.locator(".kd-tree-row[data-here]", { hasText: "RoomFullException.cs" });
      runs += 1;
      if (!(await wanted.waitFor({ timeout: 5000 }).then(() => true, () => false))) out.push(`${narrow} ${JSON.stringify(await why(p))}`);
      await p.close();
    }
  };
  await Promise.all([0, 1, 2].map(one));
  throw new Error(`PROBE ${runs} runs\n${out.slice(0, 9).join("\n")}\nPROBE END`);
});
