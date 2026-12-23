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

const REVIEW = { session: "Review changes", pull: "Review !2104" };

type Kind = "session" | "pull";
type Options = { data?: BridgeData; viewed?: string[]; changed?: string[] };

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
  const { data = orchard, viewed = VIEWED, changed = CHANGED } = options;
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: mode === "mocha" ? "dark" : "light",
    reducedMotion: "reduce",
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
  await page.locator(".kd-review-diffs").evaluate((diffs) => diffs.scrollTo(0, 0));
  return page;
}

/** Shoots the review and lays it beside its board. */
async function compare(page: Page, kind: Kind, board: string, mode: "mocha" | "latte", name = board) {
  // The boards have the focus nowhere, but for the filter's.
  await page.evaluate(() => document.querySelector<HTMLElement>(":focus:not([type=search])")?.blur());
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
      await compare(pull, "pull", "FT-states", mode, "FT-states-pull");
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
      await page.keyboard.press("Meta+p");
      await page.keyboard.type("harv");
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
      await none.keyboard.press("Meta+p");
      await none.keyboard.type("zzzz");
      await none.getByRole("button", { name: "Clear filter" }).waitFor();
      await compare(none, "session", "FT-no-match", mode);
    }, 60_000);
  }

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
    await page.keyboard.press("/");
    await page.keyboard.type("harv");
    const at = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
    await page.keyboard.press("Escape");
    expect(await at()).toBe("Filter files");
    expect(await page.getByRole("searchbox", { name: "Filter files" }).inputValue()).toBe("");
    await page.keyboard.press("Escape");
    expect(await at()).toBe("Review !2104");
    await page.close();
  }, 60_000);
});
