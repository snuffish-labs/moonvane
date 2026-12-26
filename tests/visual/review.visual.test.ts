import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff, DiffLine as Line } from "@moonvane/core";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { commentOn, cursorOn, cursorPlace, highlighted } from "./diff-page.js";
import { windowReady } from "./window-ready.js";

/**
 * A teammate's pull request's diffs in the built window, measured in Chromium: what jsdom, which lays nothing out, can't
 * tell. Screenshots go to dist/screenshots.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4178, strictPort: false },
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

const LONG = `  const message = "${"a line that runs far past the pane's right edge, ".repeat(6)}";`;
const context = (from: number, to: number): Line[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({
    kind: "context",
    text: `  step${from + i}();`,
    old: from + i,
    new: from + i,
  }));
const hunk = (start: number, lines: Line[]) => ({
  oldStart: start,
  oldLines: lines.filter((l) => l.kind !== "add").length,
  newStart: start,
  newLines: lines.filter((l) => l.kind !== "del").length,
  section: "",
  lines,
});
const file = (path: string, hunks: FileDiff["hunks"]): FileDiff => ({
  path,
  status: "modified",
  binary: false,
  added: 1,
  removed: 1,
  blob: `blob-${path}`,
  hunks,
});
const WIDE = "src/wide.ts";
/** The whole of wide.ts, for the gaps between its hunks and the class its lines sit in. */
const wholeWide = ["export class Messages {", ...Array.from({ length: 99 }, (_, i) => `  step${i + 2}();`)];
wholeWide[12] = LONG;
wholeWide[62] = "  last();";
// A declaration on a line that the diff folds away.
wholeWide[47] = "  step20() {}";
const files = [
  file(WIDE, [
    hunk(10, [
      ...context(10, 12),
      { kind: "del", text: "  const message = old;", old: 13 },
      { kind: "add", text: LONG, new: 13 },
      ...context(14, 40),
    ]),
    hunk(60, [...context(60, 62), { kind: "add", text: "  last();", new: 63 }, ...context(64, 90)]),
  ]),
  file("src/narrow.ts", [hunk(1, context(1, 40))]),
];
const pull: InboxPull = {
  id: 7,
  title: "Say the whole message",
  organization: "contoso",
  project: "web",
  projectId: "p-web",
  repository: "web-shop",
  repositoryId: "r-web-shop",
  author: { id: "anna", name: "Anna L." },
  created: new Date().toISOString(),
  draft: false,
  source: "feature/message",
  target: "main",
  head: "abc123",
  conflicts: false,
  reviewers: [{ id: "me", name: "You", vote: 0, required: false }],
  stats: { files: 2, added: 2, removed: 2 },
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  tags: [],
  about: { description: "", workItems: [], titlesError: null },
  checks: { build: "passed", policies: { passed: 1, required: 1 }, list: [] },
  url: "https://dev.azure.com/contoso/web/_git/web-shop/pullrequest/7",
  me: "me",
  askedAs: "me",
  group: "waiting",
  toWorkThrough: null,
  firstRead: {
    state: "read",
    read: {
      summary: "Says the whole message.",
      order: [],
      comments: [{ path: WIDE, line: 15, text: "Could this step wait until the message is said? ".repeat(6) }],
      signals: { minutes: 5, likelyBugs: 0, testsAdded: false },
      chapters: null,
      walk: null,
    },
  },
};
/** Where step10 is declared, outside the pull request. */
const STEPS = {
  path: "src/steps/steps.ts",
  at: [5],
  lines: [
    'import { say } from "./say.js";',
    "",
    "/** Says the message that the step before it left, and waits until it is said. */",
    "// The tenth of them.",
    'export async function step10(message = "nothing", times = 1): Promise<void> {',
    "  for (let i = 0; i < times; i++) {",
    "    await say(message);",
    "  }",
    "}",
    "",
    "export const LAST = 10;",
  ],
};
const data: BridgeData = {
  past: [],
  sessions: [],
  waiting: [],
  inbox: { state: "synced", at: new Date().toISOString(), pulls: [pull], failures: [], error: null },
  diffs: [],
  pullDiffs: files,
  pullLines: wholeWide,
  definitions: {
    step9: {
      state: "found",
      files: [{ path: "src/steps/ninth.ts", at: [1], lines: ["export function step9() {", "}"] }],
      more: false,
    },
    step10: { state: "found", files: [STEPS], more: false },
    step11: {
      state: "found",
      files: [
        {
          path: "src/steps/run.ts",
          at: [2],
          lines: ["export class Runner {", "  step11() {", "    this.step10();", "  }", "}"],
        },
        { path: "src/steps/dry-run.ts", at: [2], lines: ["export class DryRunner {", "  step11() {", "  }", "}"] },
      ],
      more: true,
    },
    step12: { state: "no-clone" },
    step20: { state: "found", files: [{ path: WIDE, at: [48], lines: wholeWide }], more: false },
    step30: {
      state: "found",
      files: [
        {
          path: "src/steps/long.ts",
          at: [9000],
          lines: Array.from({ length: 15_000 }, (_, i) =>
            i === 8999 ? "export function step30() {}" : `export const value${i} = "${"word ".repeat(i % 40)}";`,
          ),
        },
      ],
      more: false,
    },
  },
  threads: [
    {
      id: 1,
      status: "active",
      path: WIDE,
      line: 13,
      removed: false,
      iteration: null,
      comments: [
        {
          id: 1,
          author: "Jonas B.",
          text: "Does the whole message have to be on one line? ".repeat(6),
          published: new Date().toISOString(),
        },
      ],
    },
  ],
};

async function openReview(colorScheme: "dark" | "light", errors: string[]): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme,
    reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(installBridge, data);
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+Shift+p");
  await page.getByRole("button", { name: "Start review" }).click();
  await page.getByRole("tab", { name: /^Files/ }).click();
  await page.getByRole("article", { name: WIDE }).getByText("step11();").waitFor();
  return page;
}

/** What of a file's lines doesn't fit: whether they scroll the diffs, how the rows line up, and what is out of sight. */
function layout(page: Page) {
  return page.getByRole("article", { name: WIDE }).evaluate((article) => {
    const diffs = article.closest(".kd-review-diffs") as HTMLElement;
    const lines = article.querySelector(".kd-review-lines") as HTMLElement;
    const box = article.getBoundingClientRect();
    const all = (selector: string) => [...article.querySelectorAll<HTMLElement>(selector)];
    const rows = all(".kd-review-row");
    // Each part that isn't code, by its class: the file's edge must hold it, whatever its lines scrolled to.
    const framed = all(
      ".kd-review-file-head, .kd-review-sticky-scroll, .kd-review-hunk-head, .kd-review-hunk-count, .kd-review-gap, .kd-review-box, .kd-pull-thread, .kd-review-suggestion",
    );
    const cut = framed.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.left < box.left - 0.5 || r.right > box.right + 0.5;
    });
    return {
      diffsScroll: diffs.scrollWidth > diffs.clientWidth,
      linesScroll: lines.scrollWidth > lines.clientWidth,
      // The numbers are drawn at the left of each line's box.
      numbersAt: new Set(
        rows.map((r) => Math.round(r.querySelector(".kd-diff-line")?.getBoundingClientRect().left ?? 0)),
      ).size,
      rowWidths: new Set(rows.map((r) => Math.round(r.getBoundingClientRect().width))).size,
      framed: new Set(framed.map((el) => el.classList[0])).size,
      cut: cut.map((el) => el.className),
    };
  });
}

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("a file with a long line in %s", (mode, colorScheme) => {
  it("scrolls sideways inside its own box with Wrap off, its frame and notes staying put", async () => {
    const errors: string[] = [];
    const page = await openReview(colorScheme, errors);
    const wide = page.getByRole("article", { name: WIDE });
    const lines = wide.locator(".kd-review-lines");
    const wrap = wide.getByRole("button", { name: /^Wrap/ });
    await wrap.click();
    // Every kind of thing under a line: Jonas's thread, Claude's suggestion and a comment being written.
    await commentOn(wide, 16);
    // Playwright scrolls between tries when a click doesn't land at once, as on a busy machine: back to the file's top.
    await page.locator(".kd-review-diffs").evaluate((el) => {
      el.scrollTop = 0;
    });
    const inside = { diffsScroll: false, linesScroll: true, numbersAt: 1, rowWidths: 1, framed: 7, cut: [] };
    await expect.poll(() => layout(page)).toEqual(inside);
    await page.screenshot({ path: resolve(shots, `review-unwrapped-${mode}.png`) });

    // The cursor going to its line's end takes the lines with it.
    await cursorOn(wide, 13);
    await page.keyboard.press("End");
    expect(await lines.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
    await lines.evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
    expect(await layout(page)).toEqual(inside);
    await page.screenshot({ path: resolve(shots, `review-unwrapped-scrolled-${mode}.png`) });
    await page.addScriptTag({ content: axe.source });
    // A string script: tests typecheck without the DOM lib's window.axe.
    const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
    const issues = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(issues.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);

    // Further down, the header still sticks to the diffs' top, with the class around the top line under it.
    await wide.getByRole("button", { name: "Show 19 unchanged lines" }).click();
    await wide.getByText("step50();").waitFor();
    await page.locator(".kd-review-diffs").evaluate((el) => {
      el.scrollTop = 700;
    });
    await wide.getByRole("navigation", { name: "Enclosing declarations" }).waitFor();
    expect(await layout(page)).toEqual({ ...inside, framed: 8 });
    const stuck = await wide.evaluate((article) => {
      const top = (el: Element | null) => el?.getBoundingClientRect().top;
      return top(article.querySelector(".kd-review-file-head")) === top(article.closest(".kd-review-diffs"));
    });
    expect(stuck).toBe(true);
    await page.screenshot({ path: resolve(shots, `review-unwrapped-stuck-${mode}.png`) });

    // A line gone to rests under the header and the class line, not behind them, though a box between them scrolls too.
    const gap = await wide.evaluate((article) => {
      const row = article.querySelector('.kd-review-row[data-line="45"]') as HTMLElement;
      row.scrollIntoView({ block: "start" });
      const head = article.querySelector(".kd-review-file-head")?.getBoundingClientRect().bottom ?? 0;
      return Math.round(row.getBoundingClientRect().top - head);
    });
    // The class line's 22px, which starts on the header's own 1px rule.
    expect(gap).toBe(21);

    // Wrapped again, and split, nothing scrolls sideways.
    await wrap.click();
    expect(await layout(page)).toMatchObject({ diffsScroll: false, linesScroll: false, numbersAt: 1, cut: [] });
    await page.getByRole("button", { name: "Split" }).click();
    expect(await layout(page)).toMatchObject({ diffsScroll: false, linesScroll: false, cut: [] });
    await page.close();
    expect(errors).toEqual([]);
  }, 60_000);
});

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("the files by folder in %s", (mode, colorScheme) => {
  it("keeps the lines being read in place, and every row's counts inside the list", async () => {
    const LONG_NAME = "src/orders/registration/Operation.AsyncMutations.Retried.cs";
    const nested = ["src/orders/Order.cs", LONG_NAME, "src/common/users/UserManager.cs", "docs/orders.md"];
    const read = pull.firstRead?.state === "read" ? pull.firstRead.read : null;
    if (!read) throw new Error("The pull request has no first read");
    const comments = [{ path: LONG_NAME, line: 5, text: "Is this retried twice?" }];
    const chapters = [{ title: "Retried orders", story: "", note: "", paths: nested.slice(0, 2), minutes: 5 }];
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme,
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const inbox = {
      ...{ state: "synced" as const, at: new Date().toISOString(), failures: [], error: null },
      pulls: [{ ...pull, firstRead: { state: "read" as const, read: { ...read, comments, chapters } } }],
    };
    const pullDiffs = [...nested, WIDE].map((path) => ({
      ...file(path, [hunk(1, context(1, 40))]),
      added: 132,
      removed: 48,
    }));
    await page.addInitScript(installBridge, { ...data, inbox, pullDiffs, threads: [] });
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+Shift+p");
    await page.getByRole("button", { name: "Start review" }).click();
    await page.getByRole("tab", { name: /^Files/ }).click();
    const walk = page.getByRole("navigation", { name: "Changed files" });
    const reading = page.getByRole("article", { name: "src/common/users/UserManager.cs" });
    await reading.getByText("step20();").waitFor();

    // How far any count, or the switch over the list, reaches past the list's inner edge.
    const past = () =>
      walk.evaluate((nav) => {
        const edge = nav.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(nav).paddingRight);
        const ends = [...nav.querySelectorAll(".kd-file-counts, .kd-pull-walk-order")];
        return Math.max(...ends.map((el) => el.getBoundingClientRect().right - edge));
      });
    expect(await past()).toBeLessThanOrEqual(0);

    // Back at the top, a switch shows another first file, and the rail beside it follows.
    const rail = page.getByRole("complementary", { name: "Context" });
    const top = (y: number) => page.locator(".kd-review-diffs").evaluate((el, to) => el.scrollTo(0, to), y);
    await top(100);
    await top(0);
    await rail.getByText("Order.cs").waitFor();
    await walk.getByRole("button", { name: "Folders" }).click();
    await rail.getByText("orders.md").waitFor();
    await walk.getByRole("button", { name: "Suggested" }).click();
    await rail.getByText("Order.cs").waitFor();
    await page.screenshot({ path: resolve(shots, `review-suggested-${mode}.png`) });

    await reading.getByText("step20();").evaluate((line) => line.scrollIntoView({ block: "center" }));
    const at = async () => (await reading.getByText("step20();").boundingBox())?.y ?? Number.NaN;
    const before = await at();
    await walk.getByRole("button", { name: "Folders" }).click();
    expect(await at()).toBeCloseTo(before, 0);
    expect(await past()).toBeLessThanOrEqual(0);
    await page.screenshot({ path: resolve(shots, `review-folders-${mode}.png`) });
    await walk.getByRole("button", { name: "Suggested" }).click();
    expect(await at()).toBeCloseTo(before, 0);
    await walk.getByRole("button", { name: "Folders" }).click();
    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
    const issues = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(issues.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);

    // A list longer than the column leaves the switch over it whole.
    const scope = walk.getByRole("group", { name: "Order of the files" });
    const tall = (await scope.boundingBox())?.height;
    await page.setViewportSize({ width: 1440, height: 420 });
    expect((await scope.boundingBox())?.height).toBe(tall);
    await page.screenshot({ path: resolve(shots, `review-folders-short-${mode}.png`) });
    await page.setViewportSize({ width: 1440, height: 900 });

    // At the narrowest the list goes, the switch and the counts still fit.
    await page.evaluate(() => localStorage.setItem("moonvane.size.review-files", "220"));
    await page.reload();
    await windowReady(page);
    await page.keyboard.press("Meta+Shift+p");
    await page.getByRole("button", { name: "Start review" }).click();
    await page.getByRole("tab", { name: /^Files/ }).click();
    await walk.getByRole("button", { name: "Folders", pressed: true }).waitFor();
    expect(Math.round((await walk.boundingBox())?.width ?? 0)).toBe(220);
    expect(await past()).toBeLessThanOrEqual(0);
    await page.screenshot({ path: resolve(shots, `review-folders-narrow-${mode}.png`) });
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
});

/** What the overview ruler shows: its band's lines on the strip, and each mark's name and place, in shares of it. */
function ruler(page: Page) {
  return page.locator(".kd-ruler").evaluate((strip) => {
    const box = strip.getBoundingClientRect();
    const share = (el: Element | null) => {
      const r = el?.getBoundingClientRect();
      return r ? { from: (r.top - box.top) / box.height, to: (r.bottom - box.top) / box.height } : null;
    };
    const marks = [...strip.querySelectorAll<HTMLElement>(".kd-ruler-mark")];
    return {
      band: share(strip.querySelector(".kd-ruler-band")),
      marks: marks.map((m) => m.title),
      last: share(marks[1] ?? null),
      // No thread shares its width with a suggestion, so neither hides the other on one line.
      apart:
        (marks[2]?.getBoundingClientRect().right ?? Number.NaN) <=
        (marks[3]?.getBoundingClientRect().left ?? Number.NaN),
      inside: marks.every((m) => {
        const r = m.getBoundingClientRect();
        return r.left >= box.left && r.right <= box.right && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5;
      }),
    };
  });
}

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("the overview ruler in %s", (mode, colorScheme) => {
  it("marks the file in view beside its diff, and scrolls to where it is pressed or dragged", async () => {
    const errors: string[] = [];
    const page = await openReview(colorScheme, errors);
    const strip = page.locator(".kd-ruler");
    const box = await strip.boundingBox();
    if (!box) throw new Error("The ruler isn't shown");
    const start = await ruler(page);
    expect(start.marks).toEqual([
      "change 1 · line 13",
      "change 2 · line 63",
      "thread · line 13",
      "Claude's suggestion · line 15",
    ]);
    expect(start.inside).toBe(true);
    expect(start.apart).toBe(true);
    expect(start.band?.from).toBe(0);
    await page.screenshot({ path: resolve(shots, `review-ruler-${mode}.png`) });

    // Until the file is read, the strip ends at its last hunk, on line 90.
    expect(start.last?.from).toBeCloseTo(62 / 90, 2);

    // A press on line 80 of 100 or so brings it into sight, with the band over it; so does a drag back up.
    const wide = page.getByRole("article", { name: WIDE });
    const x = box.x + box.width / 2;
    await page.mouse.move(x, box.y + box.height * 0.8);
    await page.mouse.down();
    await page.waitForFunction(() => (document.querySelector(".kd-review-diffs")?.scrollTop ?? 0) > 200);
    await page.mouse.up();
    // Scrolled into, the file is read, and the strip is as long as all of it.
    await wide.getByRole("navigation", { name: "Enclosing declarations" }).waitFor();
    await page.waitForFunction(
      () =>
        (document.querySelector<HTMLElement>(".kd-ruler-mark:nth-of-type(3)")?.style.getPropertyValue("--from") ??
          "") === "62%",
    );
    const down = (await ruler(page)).band;
    expect(down?.from).toBeGreaterThan(0.3);
    await page.screenshot({ path: resolve(shots, `review-ruler-scrolled-${mode}.png`) });
    if (!down) throw new Error("The band isn't shown");
    const middle = box.y + ((down.from + down.to) / 2) * box.height;
    await page.mouse.move(x, middle);
    await page.mouse.down();
    await page.mouse.move(x, box.y, { steps: 8 });
    await page.mouse.up();
    expect((await ruler(page)).band?.from).toBe(0);
    // Zen mode hides the panels around the diffs, not the ruler, which moves out to the window's edge with them.
    await page.keyboard.press("Shift+Z");
    await page.getByRole("button", { name: "Leave zen" }).waitFor();
    const zen = await strip.boundingBox();
    expect((zen?.x ?? 0) + (zen?.width ?? 0)).toBe(page.viewportSize()?.width);
    await page.screenshot({ path: resolve(shots, `review-ruler-zen-${mode}.png`) });
    expect(await page.locator(".kd-review-diffs").evaluate((el) => el.scrollTop)).toBeLessThan(40);
    await page.close();
    expect(errors).toEqual([]);
  }, 60_000);
});

it("labels no button for the hints that is behind a file's header or the declarations under it", async () => {
  const page = await openReview("dark", []);
  const article = page.getByRole("article", { name: WIDE });
  await page.locator(".kd-review-diffs").evaluate((el) => el.scrollBy(0, 40));
  await article.locator(".kd-review-sticky-scroll").waitFor();
  // A gap's button with its top `under` pixels over the declarations' lower edge: where it is labelled, down from there.
  const labelled = async (under: number) => {
    const height = await article.evaluate((file, y) => {
      const gap = file.querySelectorAll(".kd-review-gap")[1]?.getBoundingClientRect();
      const line = file.querySelector(".kd-review-sticky-scroll")?.getBoundingClientRect();
      if (!gap || !line) throw new Error("The gap or the line isn't there");
      file.closest(".kd-review-diffs")?.scrollBy(0, gap.top - (line.bottom - y));
      return gap.height;
    }, under);
    await page.keyboard.press("f");
    await page.locator(".kd-hint").first().waitFor();
    const places = await article.evaluate((file) => {
      const gap = file.querySelectorAll(".kd-review-gap")[1]?.getBoundingClientRect();
      const end = file.querySelector(".kd-review-sticky-scroll")?.getBoundingClientRect().bottom ?? 0;
      return [...document.querySelectorAll<HTMLElement>(".kd-hint")]
        .map((label) => ({ x: Number.parseFloat(label.style.left), y: Number.parseFloat(label.style.top) }))
        .filter(({ x, y }) => gap && Math.abs(x - gap.left) < 1 && y >= gap.top - 1 && y < gap.bottom)
        .map(({ y }) => Math.round(y - end));
    });
    await page.keyboard.press("Escape");
    return { height, places };
  };
  const { height, places } = await labelled(0);
  expect(places).toEqual([0]);
  expect((await labelled(height / 2)).places).toEqual([0]);
  // Behind the declarations, and higher, behind the header.
  expect((await labelled(height)).places).toEqual([]);
  expect((await labelled(height * 2)).places).toEqual([]);
  await page.close();
}, 60_000);

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("commenting on selected code in %s", (mode, colorScheme) => {
  it("offers Comment at the selection's end, marks what it is on, and scrolls with the lines", async () => {
    const errors: string[] = [];
    const page = await openReview(colorScheme, errors);
    const article = page.getByRole("article", { name: WIDE });
    const button = page.locator(".kd-review-selection .kd-button");
    // Its word sits in the wrapped part of the long line, as a double click picks it.
    const long = article.locator(".kd-review-row", { hasText: "a line that runs" });
    // Scrolling into a file reads it whole and colours it anew, which drops a selection in it: that comes first.
    await page.locator(".kd-review-diffs").evaluate((el) => el.scrollBy(0, 40));
    await article.locator(".kd-review-sticky-scroll").waitFor();
    const at = await long.locator(".kd-diff-code").evaluate((code) => {
      const text = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
      for (let node = text.nextNode(); node; node = text.nextNode()) {
        const from = node.textContent?.lastIndexOf("edge") ?? -1;
        if (from < 0) continue;
        const word = document.createRange();
        word.setStart(node, from);
        word.setEnd(node, from + 4);
        const { right, bottom, left, top } = word.getBoundingClientRect();
        return { right, bottom, x: (left + right) / 2, y: (top + bottom) / 2 };
      }
      throw new Error("The word isn't in the line");
    });
    expect(await button.isVisible()).toBe(false);
    await page.mouse.dblclick(at.x, at.y);
    await button.waitFor();
    const placed = await button.boundingBox();
    expect(placed?.x).toBeCloseTo(at.right, 0);
    expect(placed?.y).toBeCloseTo(at.bottom + 2, 0);
    await page.screenshot({ path: resolve(shots, `review-selection-${mode}.png`) });

    await page.locator(".kd-review-diffs").evaluate((el) => el.scrollBy(0, 20));
    await expect.poll(async () => (await button.boundingBox())?.y).toBeCloseTo((placed?.y ?? 0) - 20, 0);
    // Unwrapped, the word is past the pane's edge: the button goes with it, and comes back with it.
    await page.keyboard.press("w");
    await expect.poll(async () => (await button.boundingBox())?.y).not.toBeCloseTo((placed?.y ?? 0) - 20, 0);
    await page.keyboard.press("w");
    await expect.poll(async () => (await button.boundingBox())?.y).toBeCloseTo((placed?.y ?? 0) - 20, 0);
    await button.click();
    await page.getByRole("textbox", { name: `Comment on ${WIDE} line 13` }).waitFor();
    expect(await highlighted(page, "kd-commenting")).toEqual(["edge"]);
    expect(await button.isVisible()).toBe(false);
    await page.screenshot({ path: resolve(shots, `review-selection-box-${mode}.png`) });
    await page.keyboard.press("Escape");

    // From the middle of one line to the middle of another, dragged.
    const drag = async (text: string) => {
      const box = await article.getByText(text, { exact: true }).boundingBox();
      if (!box) throw new Error(`${text} isn't shown`);
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    const [from, to] = [await drag("step16"), await drag("step18")];
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    expect(await button.isVisible()).toBe(false);
    await page.mouse.up();
    await button.waitFor();
    await page.keyboard.press("c");
    await page.getByRole("textbox", { name: `Comment on ${WIDE} lines 16–18` }).waitFor();
    expect(await highlighted(page, "kd-commenting")).toEqual(["p16();", "step17();", "ste"]);
    await page.screenshot({ path: resolve(shots, `review-selection-lines-${mode}.png`) });
    expect(errors).toEqual([]);
    await page.close();
  }, 60_000);
});

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("peeking at a definition in %s", (mode, colorScheme) => {
  it("opens on a resting pointer or gd, keeps the review where it is, and gives the focus back", async () => {
    const errors: string[] = [];
    const page = await openReview(colorScheme, errors);
    const peek = page.locator(".kd-peek");
    const wide = page.getByRole("article", { name: WIDE });
    const call = wide.getByText("step10", { exact: true });
    await page.getByRole("button", { name: "Show 9 unchanged lines" }).click();
    const ninth = page.getByRole("article", { name: WIDE }).getByText("step9", { exact: true });
    await ninth.waitFor();
    const box = await call.boundingBox();
    if (!box) throw new Error("The call isn't shown");
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
    const before = await focused();

    // A resting pointer opens it under the name and leaves the focus alone; into the peek and away again closes it.
    await call.hover();
    await peek.getByText("src/steps/steps.ts:5").waitFor();
    const opened = await peek.boundingBox();
    expect(opened?.x).toBeCloseTo(box.x, 0);
    expect(opened?.y).toBeGreaterThanOrEqual(box.y + box.height);
    expect(await focused()).toBe(before);
    await page.screenshot({ path: resolve(shots, `review-peek-${mode}.png`) });
    // The declaration's line stands on a stronger ground, so its code takes the darker step.
    const declared = peek.locator('.kd-peek-line[data-at] .kd-code[data-kind="function"]').first();
    expect(await declared.evaluate((el) => getComputedStyle(el).color)).toBe(
      mode === "mocha" ? "rgb(137, 180, 250)" : "rgb(2, 79, 221)",
    );
    await page.mouse.move((opened?.x ?? 0) + 60, (opened?.y ?? 0) + 60, { steps: 5 });
    // Longer than the 300 ms a peek waits before it closes.
    await page.waitForTimeout(500);
    expect(await peek.isVisible()).toBe(true);
    // The review's header, clear of the peek.
    await page.mouse.move(700, 62);
    await peek.waitFor({ state: "detached" });

    // From one name straight to another, resting there: the first closes and the second opens.
    await cursorOn(wide, 11);
    await call.hover();
    await peek.getByText("src/steps/steps.ts:5").waitFor();
    await ninth.hover();
    await peek.getByText("src/steps/ninth.ts:1").waitFor();
    // gd over a peek the pointer opened takes the focus into it.
    await page.keyboard.press("g");
    await page.keyboard.press("d");
    await expect.poll(focused).toBe("Definition of step9");
    await page.keyboard.press("Escape");
    await peek.waitFor({ state: "detached" });

    // gd from the cursor's line takes the focus into the peek, and Esc gives it back.
    await cursorOn(wide, 11);
    await page.keyboard.press("g");
    await page.keyboard.press("d");
    await peek.getByText("2 declarations of step11").waitFor();
    await page.screenshot({ path: resolve(shots, `review-peek-candidates-${mode}.png`) });
    await page.addScriptTag({ content: axe.source });
    const issues = async () => {
      const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
      const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      return bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
    };
    expect(await issues()).toEqual([]);
    // Picked by keys, the focus stays in the peek though the row pressed is gone.
    await peek.getByRole("button", { name: /dry-run/ }).focus();
    await page.keyboard.press("Enter");
    await peek.getByText("src/steps/dry-run.ts:2").waitFor();
    expect(await focused()).toBe("Definition of step11");
    expect(await issues()).toEqual([]);
    await page.keyboard.press("Escape");
    await peek.waitFor({ state: "detached" });
    await expect.poll(() => cursorPlace(page)).toMatch(/^Ln 11,/);

    await cursorOn(wide, 12);
    await page.keyboard.press("g");
    await page.keyboard.press("d");
    await peek.getByText("no copy of this pull request's code yet").waitFor();
    await page.screenshot({ path: resolve(shots, `review-peek-no-clone-${mode}.png`) });
    await page.close();
    expect(errors).toEqual([]);
  }, 60_000);
});

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("going on from a peek in %s", (mode, colorScheme) => {
  it("goes to a folded line, shows a long file whole at once, and lists the uses", async () => {
    const errors: string[] = [];
    const page = await openReview(colorScheme, errors);
    const peek = page.locator(".kd-peek");
    const focused = () => page.evaluate(() => document.activeElement?.getAttribute("aria-label"));
    const peekFrom = async (line: number) => {
      await cursorOn(page.getByRole("article", { name: WIDE }), line);
      await page.keyboard.press("g");
      await page.keyboard.press("d");
    };

    // The declaration is in the gap between the hunks: ↵ opens it, and the focus stays on its line.
    await peekFrom(20);
    await peek.getByText(`${WIDE}:48`).waitFor();
    await page.screenshot({ path: resolve(shots, `review-peek-foot-${mode}.png`) });
    await page.keyboard.press("Enter");
    await peek.waitFor({ state: "detached" });
    await expect.poll(() => cursorPlace(page)).toMatch(/^Ln 48,/);
    // The opened lines are drawn and coloured in this time, which must not move the cursor.
    await page.waitForTimeout(300);
    expect(await cursorPlace(page)).toMatch(/^Ln 48,/);

    // A file outside the pull request, 15,000 lines long, with its declaration in sight.
    await peekFrom(30);
    await peek.getByText("src/steps/long.ts:9000").waitFor();
    const scrolled = () => page.locator(".kd-review-diffs").evaluate((d) => d.scrollTop);
    const before = await scrolled();
    await page.keyboard.press("Enter");
    await peek.locator(".kd-peek-block").first().waitFor({ state: "attached" });
    const linesIn = (texts: Element[]) => texts.reduce((n, t) => n + (t.textContent ?? "").split("\n").length, 0);
    expect(await peek.locator(".kd-peek-text").evaluateAll(linesIn)).toBe(15_000);
    const inSight = () =>
      peek.locator("[data-at]").evaluate((row) => {
        const box = row.closest(".kd-peek-code")?.getBoundingClientRect();
        const at = row.getBoundingClientRect();
        return box !== undefined && at.top >= box.top && at.bottom <= box.bottom;
      });
    expect(await inSight()).toBe(true);
    // The blocks drawn since are as tall as their text was, so nothing moved.
    await page.waitForTimeout(300);
    expect(await inSight()).toBe(true);
    // Only the lines near those in sight are drawn one by one, which is what keeps a long file from stalling the
    // window. Counted, not timed: a time depends on the machine.
    expect(await peek.locator(".kd-peek-line:not([data-later])").count()).toBeLessThan(1000);
    expect(await scrolled()).toBe(before);
    expect(await focused()).toBe("Lines of src/steps/long.ts");
    expect(await cursorPlace(page)).toBe("Ln 9000, Col 1");
    await page.screenshot({ path: resolve(shots, `review-peek-whole-${mode}.png`) });
    await page.keyboard.press("Escape");
    await peek.waitFor({ state: "detached" });

    await peekFrom(63);
    await peek.getByText("Couldn't look for last").waitFor();
    await page.keyboard.press("Shift+Enter");
    await peek.getByRole("list", { name: "Uses of last in this PR" }).waitFor();
    await page.screenshot({ path: resolve(shots, `review-peek-uses-${mode}.png`) });
    await page.addScriptTag({ content: axe.source });
    const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
    const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
    expect(bad.map((v) => v.id)).toEqual([]);
    await peek.getByRole("button", { name: `${WIDE}:63` }).click();
    await peek.waitFor({ state: "detached" });
    await expect.poll(() => cursorPlace(page)).toMatch(/^Ln 63,/);
    await page.close();
    expect(errors).toEqual([]);
  }, 60_000);
});

/** The guide's own pictures, so a changed, a new, a deleted and a small one are real files of real sizes. */
const guidePicture = (name: string) => readFileSync(resolve(root, "docs", "guide", "images", name)).toString("base64");
const picture = (path: string, status: FileDiff["status"], blob: string, oldBlob?: string): FileDiff => ({
  ...{ path, status, binary: true, added: 0, removed: 0, blob, hunks: [] },
  ...(oldBlob ? { oldBlob } : {}),
});
const pictures: BridgeData = {
  ...data,
  pullDiffs: [
    picture("docs/images/home.png", "modified", "home", "history"),
    picture("docs/images/new-plan.png", "added", "plan"),
    picture("docs/images/old.png", "deleted", "0".repeat(40), "history"),
    picture("fonts/figtree.woff2", "modified", "font", "font-before"),
  ],
  images: {
    home: guidePicture("home.png"),
    history: guidePicture("home-latte.png"),
    plan: guidePicture("new-plan.png"),
  },
};

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("a review's pictures in %s", (mode, colorScheme) => {
  it("fit in their file before beside after, stack in a narrow window, and open at full size until Esc", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme,
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await page.addInitScript(installBridge, pictures);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+Shift+p");
    await page.getByRole("button", { name: "Start review" }).click();
    await page.getByRole("tab", { name: /^Files/ }).click();
    const changed = page.getByRole("article", { name: "docs/images/home.png" });
    await changed.getByText(/^Before · \d+ × \d+$/).waitFor();
    await changed.getByText(/^After · \d+ × \d+$/).waitFor();
    const boxes = async () => {
      const [file, ...sides] = await Promise.all(
        [changed, ...(await changed.locator("figure img").all())].map((l) => l.boundingBox()),
      );
      const [before, after] = sides;
      if (!file || !before || !after) throw new Error("A picture has no box");
      const fits = sides.every((s) => s && s.x >= file.x && s.x + s.width <= file.x + file.width);
      return { fits, beside: before.y === after.y && after.x > before.x, below: after.y >= before.y + before.height };
    };
    expect(await boxes()).toEqual({ fits: true, beside: true, below: false });
    await page.screenshot({ path: resolve(shots, `review-pictures-${mode}.png`) });
    await changed.getByRole("button", { name: "View docs/images/home.png, after" }).click();
    const viewer = page.getByRole("dialog", { name: "docs/images/home.png, after" });
    await viewer.waitFor();
    await page.screenshot({ path: resolve(shots, `review-picture-open-${mode}.png`) });
    // V marks a file viewed and Esc leaves the review, but not from the picture over it.
    await page.keyboard.press("v");
    await page.keyboard.press("Escape");
    await viewer.waitFor({ state: "hidden" });
    await changed.locator("figure").first().waitFor();
    await page.setViewportSize({ width: 560, height: 900 });
    expect(await boxes()).toEqual({ fits: true, beside: false, below: true });
    await page.screenshot({ path: resolve(shots, `review-pictures-narrow-${mode}.png`) });
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole("article", { name: "fonts/figtree.woff2" }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: resolve(shots, `review-pictures-end-${mode}.png`) });
    await page.close();
  });
});
