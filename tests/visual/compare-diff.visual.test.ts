import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { installBridge } from "../../src/renderer/example/bridge.js";
import { allocator, DRAFT, PATH } from "../../src/renderer/example/diff-data.js";
import { commentOn } from "./diff-page.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/**
 * The diff's part of `npm run compare`: a review with the DX boards' own file, shot at 1440×900 in Mocha and Latte beside
 * the board. The colours the board gives a line are measured too, since a grey a shade off looks right in a picture.
 */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const shots = resolve(root, "dist", "screenshots");
const out = resolve(shots, "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4188, strictPort: false },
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

/** Opens the review of the board's file, with one suggestion of Claude's; `draft` adds the board's one of yours. */
async function open(mode: "mocha" | "latte", data = allocator): Promise<{ page: Page; article: Locator }> {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: mode === "mocha" ? "dark" : "light",
    reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await page.addInitScript(installBridge, data);
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+Shift+p");
  await page.getByRole("button", { name: "Start review" }).click();
  await page.getByRole("tab", { name: /^Files/ }).click();
  const article = page.getByRole("article", { name: PATH });
  await article.locator(".kd-code").first().waitFor();
  return { page, article };
}
async function draft(page: Page, article: Locator) {
  await commentOn(article, 37);
  await page.keyboard.type(DRAFT);
  await article.getByRole("button", { name: /Add to my review/ }).click();
  await article.getByText(DRAFT).waitFor();
}

/** The colour a computed style names, as hex. */
const hex = (style: string) =>
  `#${(style.match(/\d+/g) ?? [])
    .slice(0, 3)
    .map((v) => Number(v).toString(16).padStart(2, "0"))
    .join("")}`;
/** A computed colour as hex. */
const colour = async (part: Locator, property: "color" | "backgroundColor") =>
  hex(await part.evaluate((el, name) => getComputedStyle(el)[name], property));

const LINES = {
  mocha: { add: "#182c1f", del: "#371e24", addWord: "#1c472a", delWord: "#5f2935" },
  latte: { add: "#dcf7e1", del: "#ffe3e6", addWord: "#b9eec2", delWord: "#ffc7cd" },
};

/** A line's first shadow, its bar, as its colour and place; null for a line whose bar isn't drawn. */
const barOf = (shadows: string) => {
  const [, colour = "", place] = shadows.match(/^(rgba?\([^)]*\)) ([^,]*)/) ?? [];
  return colour.startsWith("rgba") ? null : [hex(colour), place];
};
/** A line's gutter: its colours, and where it stands from its file's left edge. */
async function gutter(line: Locator) {
  const seen = await line.evaluate((el) => {
    const code = el.querySelector(".kd-diff-code") as HTMLElement;
    const edge = (el.closest(".kd-review-lines") as HTMLElement).getBoundingClientRect().left;
    return {
      // The old number, then the new one with the sign: both are drawn, not text.
      numbers: ["::before", "::after"].map((drawn) => getComputedStyle(el, drawn).color),
      bar: getComputedStyle(el).boxShadow,
      ground: el.getBoundingClientRect().left - edge,
      code: Math.round(code.getBoundingClientRect().left - edge),
      row: getComputedStyle(el).lineHeight,
      ligatures: getComputedStyle(code).fontVariantLigatures,
    };
  });
  return {
    ...seen,
    numbers: seen.numbers.map(hex),
    bar: barOf(seen.bar),
  };
}

/** What the board gives a line's gutter: the colour of its numbers and sign, its bar's, and the code's column after it. */
const gutterOf = (number: string, bar: string | null) => ({
  numbers: [number, number],
  bar: bar && [bar, "3px 0px 0px 0px inset"],
  ground: 0,
  code: 102,
  row: "20px",
  ligatures: "none",
});
const GUTTER = {
  mocha: {
    plain: gutterOf("#81869e", null),
    add: gutterOf("#a6e3a1", "#a6e3a1"),
    del: gutterOf("#f38ba8", "#f38ba8"),
  },
  latte: {
    plain: gutterOf("#656879", null),
    add: gutterOf("#047600", "#047600"),
    del: gutterOf("#c3002d", "#c3002d"),
  },
};

/** A token of each role in the board's file, with its colour and its style: first on a line's ground, then on a word's. */
const TOKENS = {
  mocha: {
    line: {
      "keyword readonly": "#cba6f7 normal",
      "function AllocateAsync": "#89b4fa normal",
      "type FruitKind": "#f9e2af normal",
      'string "cool rooms are full"': "#a6e3a1 normal",
      "number 2.0m": "#fab387 normal",
      "operator =": "#89dceb normal",
      "property Raspberry": "#b4befe normal",
      "parameter harvest": "#eba0ac italic",
      "tag summary": "#74c7ec normal",
      "punct <": "#9399b2 normal",
      "comment ///": "#9399b2 italic",
      "doc Splits a harvest into pallets and books a cool room for each one. A room": "#bac2de italic",
    },
    word: { "number 40": "#fab387 normal" },
  },
  latte: {
    line: {
      "keyword readonly": "#8737ee normal",
      "function AllocateAsync": "#155ded normal",
      "type FruitKind": "#a15400 normal",
      'string "cool rooms are full"': "#0f7a00 normal",
      "number 2.0m": "#c72d00 normal",
      "operator =": "#006eab normal",
      "property Raspberry": "#4e5ed0 normal",
      "parameter harvest": "#c9253c italic",
      "tag summary": "#007389 normal",
      "punct <": "#65687b normal",
      "comment ///": "#65687b italic",
      "doc Splits a harvest into pallets and books a cool room for each one. A room": "#5c5f77 italic",
    },
    word: { "number 40": "#b81800 normal" },
  },
};
/** Every token drawn in the file, as `role text`, with its colour and its style. */
async function tokensOf(article: Locator, on: "line" | "word") {
  const seen = await article.locator(".kd-diff-code .kd-code").evaluateAll(
    (codes, marked) =>
      codes
        .filter((el) => Boolean(el.closest(".kd-diff-mark")) === marked)
        .map((el) => {
          const style = getComputedStyle(el);
          return [`${el.getAttribute("data-kind")} ${el.textContent.trim()}`, style.color, style.fontStyle] as const;
        }),
    on === "word",
  );
  return Object.fromEntries(seen.map(([token, color, style]) => [token, `${hex(color)} ${style}`]));
}

/** The same change to a longer file, where the old side is still under line 1,000 and the new side is past it. */
const long: BridgeData = {
  ...allocator,
  pullDiffs: (allocator.pullDiffs ?? []).map((file) => ({
    ...file,
    hunks: file.hunks.map((h) => ({
      ...h,
      oldStart: h.oldStart + 970,
      newStart: h.newStart + 970,
      lines: h.lines.map((l) => ({
        ...l,
        ...(l.old === undefined ? {} : { old: l.old + 970 }),
        ...(l.new === undefined ? {} : { new: l.new + 970 }),
      })),
    })),
  })),
};

describe("the diff beside its board", () => {
  for (const mode of ["mocha", "latte"] as const) {
    it(`shoots DX-diff and measures its lines in ${mode}`, async () => {
      const { page, article } = await open(mode);
      await draft(page, article);
      const row = (kind: string, text: string) =>
        article.locator(`.kd-diff-line[data-kind="${kind}"]`, { hasText: text });
      const removed = row("del", "Chunk(40)");
      const added = row("add", "Chunk(MaxCratesPerPallet)");
      expect({
        add: await colour(added, "backgroundColor"),
        del: await colour(removed, "backgroundColor"),
        addWord: await colour(added.locator(".kd-diff-mark"), "backgroundColor"),
        delWord: await colour(removed.locator(".kd-diff-mark"), "backgroundColor"),
      }).toEqual(LINES[mode]);

      await article.locator("..").evaluate((diffs) => diffs.scrollTo(0, 0));
      expect({
        plain: await gutter(row("ctx", "_log = log;")),
        add: await gutter(row("add", "CancellationToken ct)")),
        del: await gutter(removed),
      }).toEqual(GUTTER[mode]);
      // Changed words in a row share one mark, its corners at the run's ends alone where it wraps.
      const run = row("del", "AllocateAsync(Harvest harvest)").locator(".kd-diff-mark");
      expect(await run.allTextContents()).toEqual(["Harvest harvest)"]);
      expect(await run.evaluate((el) => [el.getClientRects().length, getComputedStyle(el).boxDecorationBreak])).toEqual(
        [2, "slice"],
      );
      expect(await tokensOf(article, "line")).toMatchObject(TOKENS[mode].line);
      expect(await tokensOf(article, "word")).toMatchObject(TOKENS[mode].word);
      // Claude's suggestion, in the room the line's + shows in.
      const suggested = article.locator(".kd-review-row", { hasText: "AllocationResult.Partial" });
      expect(
        await suggested.evaluate((el) => {
          const dot = getComputedStyle(el, "::after");
          return [dot.left, dot.top, dot.width, dot.height];
        }),
      ).toEqual(["5px", "7px", "6px", "6px"]);
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.mouse.move(5, 5);
      const build = await page.screenshot({ path: resolve(out, "build", `DX-diff-${mode}.png`) });
      const board = readFileSync(resolve(boards, `DX-diff-${mode}.png`));
      await sideBySide(page, `DX-diff, ${mode}`, board, build, resolve(out, `DX-diff-${mode}.png`));
      await page.close();
    }, 60_000);

    it(`keeps the numbers past line 999 apart in ${mode}, unified and split`, async () => {
      const { page, article } = await open(mode, long);
      const apart = () =>
        article.locator(".kd-diff-line").evaluateAll((lines) => {
          // The numbers are drawn, so their width is counted: every character of the font is as wide.
          const probe = document.createElement("canvas").getContext("2d") as CanvasRenderingContext2D;
          probe.font = getComputedStyle(lines[0] as Element).font;
          const character = probe.measureText("0").width;
          const wide = (line: HTMLElement) => {
            const { old = "", new: now = "" } = line.dataset;
            // Unified, the new number stands with the sign after it; split, one number stands before the sign.
            const [first, second] = line.closest("[data-split]")
              ? [old.length + now.length, 1]
              : [old.length, now.length + 2];
            const room = (drawn: string) => Number.parseFloat(getComputedStyle(line, drawn).width) + 0.5;
            return first * character > room("::before") || second * character > room("::after");
          };
          return {
            lines: lines.length,
            touching: lines.filter((line) => wide(line as HTMLElement)).length,
            code: [
              ...new Set(
                lines.map((line) => {
                  const code = line.querySelector(".kd-diff-code") as HTMLElement;
                  return Math.round(code.getBoundingClientRect().left - line.getBoundingClientRect().left);
                }),
              ),
            ],
          };
        });
      expect(await apart()).toEqual({ lines: 41, touching: 0, code: [117] });
      await page.getByRole("button", { name: "Split" }).click();
      await article.locator("[data-split]").first().waitFor();
      expect(await apart()).toEqual({ lines: 60, touching: 0, code: [78] });
      await article.getByText("return AllocationResult.Partial").last().scrollIntoViewIfNeeded();
      await page.screenshot({ path: resolve(shots, `diff-split-${mode}.png`) });
      await page.close();
    }, 60_000);
  }
});
