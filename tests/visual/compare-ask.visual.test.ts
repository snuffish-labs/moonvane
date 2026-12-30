import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { FileDiff, DiffLine as Line } from "@moonvane/core";
import axe from "axe-core";
import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { questionText } from "../../src/renderer/review/question.js";
import type { MoonVaneBridge } from "../../src/shared/ipc.js";
import { builtPages, cursorOn } from "./diff-page.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** Asking Claude in a session's Review beside its boards (AQ3, AQ4), part of `npm run compare`. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
const open = builtPages(4196);

const PATH = "src/cart/vat.ts";
const ROWS: [Line["kind"], string][] = [
  ["context", 'import type { Line, Ore } from "./types";'],
  ["context", ""],
  ["context", "/** The order's VAT, and each line's share of it. */"],
  ["context", "export function orderVat(lines: Line[]) {"],
  ["del", "  const each = lines.map((l) => round(vatOf(l)));"],
  ["del", "  return { vat: sum(each), lines: each };"],
  ["add", "  const vat = round(sum(lines.map(vatOf)));"],
  ["add", "  return { vat, lines: splitVat(vat, lines) };"],
  ["context", "}"],
  ["context", ""],
  ["add", "/** Shares the order's VAT between its lines, so they add up to it. */"],
  ["add", "export function splitVat(vat: Ore, lines: Line[]) {"],
  ["add", "  const exact = lines.map(vatOf);"],
  ["add", "  const out = exact.map(Math.floor);"],
  ["add", "  const left = vat - sum(out);"],
  ["add", "  const first = byRemainder(exact).slice(0, left);"],
  ["add", "  for (const i of first) out[i] += 1;"],
  ["add", "  return out;"],
  ["add", "}"],
  ["add", ""],
  ["context", "function vatOf(line: Line): number {"],
  ["context", "  return line.price * line.count * line.rate;"],
  ["context", "}"],
];
let [old, now] = [14, 14];
const lines: Line[] = ROWS.map(([kind, text]) => ({
  kind,
  text,
  ...(kind !== "add" && { old: old++ }),
  ...(kind !== "del" && { new: now++ }),
}));
const vat: FileDiff = {
  path: PATH,
  status: "modified",
  binary: false,
  added: 12,
  removed: 2,
  blob: "vat",
  hunks: [{ oldStart: 14, oldLines: old - 14, newStart: 14, newLines: now - 14, section: "", lines }],
};
/** The same once Claude has changed line 25. */
const floorless: FileDiff = {
  ...vat,
  blob: "vat2",
  hunks: vat.hunks.map((h) => ({
    ...h,
    lines: h.lines.map((l) => ({ ...l, text: l.text.replace("Math.floor", "Math.trunc") })),
  })),
};
const cwd = "/Users/me/work/shop-web";
const said = (content: string) => ({ type: "text" as const, content });
const ABOUT = { path: PATH, line: 25, end: 27, removed: false };
const CODE = lines.flatMap((l) => (l.new && l.new >= 25 && l.new <= 27 ? [l.text] : []));
const question = (id: string, words: string) => ({
  id,
  role: "user" as const,
  parts: [said(questionText(words, ABOUT, CODE, true))],
});
const read = (id: string, file: string, offset?: number) => [
  {
    type: "tool-call" as const,
    id,
    name: "Read",
    arguments: "",
    input: { file_path: `${cwd}/src/cart/${file}`, ...(offset && { offset }) },
    state: "input-complete" as const,
  },
  { type: "tool-result" as const, toolCallId: id, content: "…", state: "complete" as const },
];
const ANSWERED = [
  question("q1", "Why round down first and not to the nearest?"),
  {
    id: "a1",
    role: "assistant" as const,
    parts: [
      ...read("r1", "remainder.ts", 4),
      said(
        "Rounded to the nearest, the lines can add up to **more** than the order's VAT as well as less, and then a line would have to give an öre back. Rounded down they can only fall short, by less than one öre each, so `left` is at most `lines.length - 1` and no line gets more than one.",
      ),
    ],
  },
  question("q2", "Is that tested for a refund, where the amounts are negative?"),
  {
    id: "a2",
    role: "assistant" as const,
    parts: [
      ...read("r2", "vat.test.ts"),
      said(
        "No. `vat.test.ts:18` has only sales. With negative amounts `Math.floor` rounds away from zero, so I would add a test before trusting it.",
      ),
    ],
  },
];
/** The window over a session whose Review shows vat.ts; `busy`: Claude is in a turn. */
const session = (busy: boolean): BridgeData => ({
  past: [],
  inbox: { state: "signed-out" },
  diffs: [vat],
  waiting: [],
  sessions: [{ id: "1", title: "Cart total rounding", cwd, state: "running", startedAt: Date.now() }],
  said: {
    "1": [
      {
        type: "hello",
        auth: "subscription",
        messages: busy ? [{ id: "u", role: "user", parts: [said("Share the VAT between the lines")] }] : ANSWERED,
        cards: [],
        openScreens: [],
        busy,
        handover: null,
        stopped: false,
      },
    ],
  },
});

async function review(mode: "mocha" | "latte", busy = false) {
  const page = await open(mode, "mac", session(busy));
  // The window keeps the bridge's functions as it starts, so the diff after Claude's edit has to wait in them.
  await page.addInitScript(
    (files) => {
      const { review } = (window as unknown as { moonvane: MoonVaneBridge }).moonvane;
      const { diff, lines } = review;
      const isEdited = () => Reflect.has(window, "edited");
      review.diff = async (...of) => (isEdited() ? files : diff(...of));
      review.lines = async (...of) =>
        isEdited()
          ? files.flatMap((f) => f.hunks.flatMap((h) => h.lines.flatMap((l) => (l.new ? [l.text] : []))))
          : lines(...of);
    },
    [floorless],
  );
  await page.reload();
  await windowReady(page);
  await page.setViewportSize({ width: 1440, height: 1200 });
  await page.locator(".kd-session", { hasText: "Cart total rounding" }).click();
  await page.keyboard.press("Shift+Meta+r");
  const article = page.getByRole("article", { name: PATH });
  await article.locator(".kd-code").first().waitFor();
  return { page, article };
}

/** Selects the lines from `from` to `to` with the keys, as a reader does. */
async function select(page: Page, article: Locator, from: number, to: number) {
  await cursorOn(article, from);
  for (let n = from; n < to; n++) await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+End");
}

/** Opens the box on what was said of lines 25 to 27. */
async function answered(page: Page, article: Locator) {
  await select(page, article, 25, 27);
  await page.keyboard.press("Meta+l");
  const box = article.getByRole("region", { name: "Ask Claude about lines 25–27" });
  await box.getByText("Is that tested for a refund").waitFor();
  await accessible(page);
  // From an empty question on to the chat, and by the place over a question back to what was said, as the board has it.
  await page.keyboard.press("Meta+l");
  await page
    .getByRole("button", { name: /^Open src\/cart\/vat\.ts line 25 in Review/ })
    .first()
    .click({ timeout: 5_000 });
  await box.getByRole("button", { name: /^Turn into comment/ }).waitFor();
  return box;
}

/** The board and the file's top in the build, cut as the board is. */
async function compare(page: Page, article: Locator, name: string, mode: string) {
  mkdirSync(resolve(out, "build"), { recursive: true });
  const board = readFileSync(resolve(boards, `${name}-${mode}.png`));
  // Drawn at two pixels to one: a PNG says its size at byte 16.
  const [width, height] = [board.readUInt32BE(16) / 2, board.readUInt32BE(20) / 2];
  await page.mouse.move(5, 5);
  const at = await article.boundingBox();
  if (!at) throw new Error("The file isn't shown");
  const build = await page.screenshot({
    path: resolve(out, "build", `${name}-${mode}.png`),
    clip: { x: at.x - 12, y: at.y - 12, width, height },
  });
  await sideBySide(page, `${name}, ${mode}`, board, build, resolve(out, `${name}-${mode}.png`), width, height);
  await page.close();
}

async function accessible(page: Page) {
  await page.addScriptTag({ content: axe.source });
  // A link to a line is named "Open src/b.ts line 1", in every chat, where it reads b.ts:1.
  const rules = { rules: { "label-content-name-mismatch": { enabled: false } } };
  const found = (await page.evaluate(`axe.run(".kd-ask-under", ${JSON.stringify(rules)})`)) as axe.AxeResults;
  expect(found.violations.map((v) => v.id)).toEqual([]);
}

describe.each(["mocha", "latte"] as const)("asking Claude in Review beside its boards in %s", (mode) => {
  it("offers Ask beside Comment as AQ-select", async () => {
    const { page, article } = await review(mode);
    await select(page, article, 25, 27);
    // The buttons follow the selection a moment after each key, so both are read at once, under its last line.
    const line = await article.locator('.kd-review-row[data-at="27"][data-side="new"]').elementHandle();
    const placed = await page.waitForFunction((row) => {
      const [comment, ask] = [...document.querySelectorAll(".kd-review-selection button")].map((b) =>
        b.getBoundingClientRect(),
      );
      const middle = row && (row.getBoundingClientRect().top + row.getBoundingClientRect().bottom) / 2;
      return (
        comment && ask && middle && comment.top > middle && { down: ask.y - comment.y, gap: ask.x - comment.right }
      );
    }, line);
    expect(await placed.jsonValue()).toEqual({ down: 0, gap: 8 });
    await compare(page, article, "AQ-select", mode);
  });

  it("asks from a line's menu as AQ-menu", async () => {
    const { page, article } = await review(mode);
    const line = article.locator('.kd-review-row[data-at="18"][data-side="new"] .kd-diff-code');
    await line.click({ button: "right", position: { x: 150, y: 10 } });
    await page.getByRole("menuitem", { name: /^Ask Claude about this line/ }).waitFor();
    await compare(page, article, "AQ-menu", mode);
  });

  it("asks about the cursor's line as AQ-line", async () => {
    const { page, article } = await review(mode);
    await cursorOn(article, 18);
    await page.keyboard.press("Meta+l");
    const box = article.getByRole("region", { name: "Ask Claude about line 18" });
    await box.waitFor();
    await page.keyboard.type("Which rounding is round here?");
    await accessible(page);
    const top = async (at: Locator) => (await at.boundingBox())?.y ?? 0;
    const row = (n: number) => article.locator(`.kd-review-row[data-at="${n}"][data-side="new"]`);
    expect(await top(box)).toBeGreaterThan(await top(row(18)));
    expect(await top(box)).toBeLessThan(await top(row(19)));
    await compare(page, article, "AQ-line", mode);
  });

  it("shows what was said of the lines as AQ-answer", async () => {
    const { page, article } = await review(mode);
    await answered(page, article);
    await compare(page, article, "AQ-answer", mode);
  });

  it("stays when Claude has changed the lines as AQ-changed", async () => {
    const { page, article } = await review(mode);
    const box = await answered(page, article);
    await page.evaluate("window.edited = true");
    // Another scope reads the diff again.
    await page.getByRole("button", { name: "Whole session" }).click();
    await box.getByText("These lines have changed since").waitFor();
    await box.getByText("Is that tested for a refund").waitFor();
    await accessible(page);
    await compare(page, article, "AQ-changed", mode);
  });

  it("waits for the turn Claude is in as AQ-waits", async () => {
    const { page, article } = await review(mode, true);
    await cursorOn(article, 18);
    await page.keyboard.press("Meta+l");
    await page.keyboard.type("Where else is orderVat called?");
    await page.keyboard.press("Enter");
    await article.getByText("Goes in when Claude finishes").waitFor();
    await accessible(page);
    await compare(page, article, "AQ-waits", mode);
  });
});

describe("the end of an answer that goes on under the window's edge", () => {
  const hello = (words: string[], busy: boolean) => ({
    type: "hello",
    auth: "subscription",
    messages: [
      question("q1", "Why round down first?"),
      ...(words.length > 0 ? [{ id: "a1", role: "assistant" as const, parts: [said(words.join("\n\n"))] }] : []),
    ],
    cards: [],
    openScreens: [],
    busy,
    handover: null,
    stopped: false,
  });
  const words = (count: number) => Array.from({ length: count }, (_, i) => `Reason ${i + 1} to round down.`);

  /** Asks about lines 25 to 27 in a window too low for the answer. */
  async function asked() {
    const { page, article } = await review("mocha");
    await page.setViewportSize({ width: 1440, height: 760 });
    await page.evaluate(`window.say(${JSON.stringify({ ...hello([], false), messages: [] })})`);
    await select(page, article, 25, 27);
    await page.keyboard.press("Meta+l");
    await page.keyboard.type("Why round down first?");
    await page.keyboard.press("Enter");
    const says = (count: number, busy: boolean) =>
      page.evaluate(`window.say(${JSON.stringify(hello(words(count), busy))})`);
    await says(0, true);
    const box = article.getByRole("region", { name: "Ask Claude about lines 25–27" });
    const diffs = page.locator(".kd-review-diffs");
    /** How far what `of` finds ends under the diffs' bottom. */
    const under = async (of: Locator) => {
      const [at, pane] = [await of.boundingBox(), await diffs.boundingBox()];
      if (!at || !pane) throw new Error("It isn't shown");
      return at.y + at.height - pane.y - pane.height;
    };
    const top = () => diffs.evaluate((el) => el.scrollTop);
    return { page, article, box, diffs, says, under, top };
  }

  it("comes into view as Claude writes it, with the buttons once it is whole", async () => {
    const { page, article, box, says, under, top } = await asked();
    const before = await top();
    for (const count of [4, 8, 14]) {
      await says(count, true);
      const newest = box.getByText(`Reason ${count} to`);
      await newest.waitFor();
      await expect.poll(() => under(newest)).toBeLessThan(0);
    }
    expect(await top()).toBeGreaterThan(before);
    await says(20, false);
    await box.getByRole("button", { name: /^Turn into comment/ }).waitFor();
    await expect.poll(() => under(box)).toBeLessThan(0);
    const [first, head] = [
      await article.locator('.kd-review-row[data-at="25"][data-side="new"]').boundingBox(),
      await article.locator(".kd-review-file-head").boundingBox(),
    ];
    // The lines asked about stay under the file's stuck header.
    expect(first?.y).toBeGreaterThanOrEqual((head?.y ?? 0) + (head?.height ?? 0));
    await page.close();
  });

  it("leaves the diffs alone once you have scrolled them", async () => {
    const { page, box, diffs, says, under, top } = await asked();
    await says(8, true);
    await expect.poll(() => under(box.getByText("Reason 8 to"))).toBeLessThan(0);
    await diffs.evaluate((el) => el.scrollTo(0, 0));
    await says(20, false);
    await box.getByRole("button", { name: /^Turn into comment/ }).waitFor({ state: "attached" });
    await page.evaluate("new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))");
    expect(await top()).toBe(0);
    await page.close();
  });
});
