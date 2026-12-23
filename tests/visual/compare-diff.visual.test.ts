import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BridgeData } from "./bridge.js";
import { installBridge, windowReady } from "./bridge.js";
import { allocator, DRAFT, PATH } from "./diff-data.js";
import { sideBySide } from "./side-by-side.js";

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
  const article = page.getByRole("article", { name: PATH });
  await article.locator(".kd-code").first().waitFor();
  return { page, article };
}
async function draft(page: Page, article: Locator) {
  await article.getByRole("button", { name: "Comment on line 37", exact: true }).click();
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

/** A shadow as its colour and its place, and none as null. */
const shadowOf = (style: string) => (style === "none" ? null : [hex(style), style.slice(style.indexOf(")") + 2)]);
/** A line's gutter: its colours, and where it stands from its file's left edge. */
async function gutter(line: Locator) {
  const seen = await line.evaluate((el) => {
    const sign = el.querySelector(".kd-diff-sign") as HTMLElement;
    const code = el.querySelector(".kd-diff-code") as HTMLElement;
    const edge = (el.closest(".kd-review-lines") as HTMLElement).getBoundingClientRect().left;
    return {
      numbers: [...el.querySelectorAll(".kd-diff-no")].map((n) => getComputedStyle(n).color),
      sign: getComputedStyle(sign).color,
      bar: getComputedStyle(el).boxShadow,
      hairline: getComputedStyle(code).boxShadow,
      ground: el.getBoundingClientRect().left - edge,
      code: Math.round(
        code.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(code).paddingLeft) - edge,
      ),
      row: getComputedStyle(el).lineHeight,
      ligatures: getComputedStyle(code).fontVariantLigatures,
    };
  });
  return {
    ...seen,
    numbers: seen.numbers.map(hex),
    sign: hex(seen.sign),
    bar: shadowOf(seen.bar),
    hairline: shadowOf(seen.hairline),
  };
}

/** What the board gives a line's gutter: its numbers' and its sign's colour, its bar's and its hairline's. */
const gutterOf = (number: string, sign: string, bar: string | null, hairline: string) => ({
  numbers: [number, number],
  sign,
  bar: bar && [bar, "3px 0px 0px 0px inset"],
  hairline: [hairline, "1px 0px 0px 0px inset"],
  ground: 0,
  code: 102,
  row: "20px",
  ligatures: "none",
});
const GUTTER = {
  mocha: {
    plain: gutterOf("#81869e", "#cdd6f4", null, "#313244"),
    add: gutterOf("#a6e3a1", "#a6e3a1", "#a6e3a1", "#313244"),
    del: gutterOf("#f38ba8", "#f38ba8", "#f38ba8", "#313244"),
  },
  latte: {
    plain: gutterOf("#656879", "#4c4f69", null, "#dce0e8"),
    add: gutterOf("#047600", "#047600", "#047600", "#dce0e8"),
    del: gutterOf("#c3002d", "#c3002d", "#c3002d", "#dce0e8"),
  },
};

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
      // Claude's suggestion, in the room the line's + shows in.
      const mark = article
        .locator(".kd-review-row", { hasText: "AllocationResult.Partial" })
        .locator(".kd-review-mark");
      expect(
        await mark.evaluate((el: HTMLElement) => [el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight]),
      ).toEqual([5, 7, 6, 6]);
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
          const words = document.createRange();
          const at = lines.map((line) => {
            const parts = [...line.querySelectorAll(".kd-diff-no, .kd-diff-sign")];
            return parts
              .filter((part) => part.textContent.trim())
              .map((part) => {
                words.selectNodeContents(part);
                return words.getBoundingClientRect();
              });
          });
          return {
            lines: lines.length,
            touching: at.filter((parts) => parts.some((part, i) => part.right > (parts[i + 1]?.left ?? Infinity) - 4))
              .length,
            code: [
              ...new Set(
                lines.map((line) => {
                  const code = line.querySelector(".kd-diff-code") as HTMLElement;
                  return Math.round(code.getBoundingClientRect().left - line.getBoundingClientRect().left) + 4;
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
