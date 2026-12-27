import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { FileDiff } from "@moonvane/core";
import { extractSurfaceSummary, parseAndValidateSurface } from "@moonvane/dsl";
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { cartHello } from "../../src/renderer/example/cart.js";
import { allocator } from "../../src/renderer/example/diff-data.js";
import { SURFACE_EVENTS } from "../../src/renderer/session/surface-store.js";
import { builtPages, diffPages } from "./diff-page.js";
import { drawn } from "./drawn.js";
import { sideBySide } from "./side-by-side.js";

/**
 * ⌘F's part of `npm run compare`: the find box over a review, beside its board. What only a browser does is checked here
 * too: the marks, and that a match far down the review comes into sight.
 */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const shots = resolve(root, "dist", "screenshots");
const out = resolve(shots, "compare");
const open = diffPages(4201);
const openWindow = builtPages(4203);

/** A changed file from its text, whose added lines start with +. */
function changed(path: string, start: number, text: string): FileDiff {
  let old = start;
  const lines = text.split("\n").map((l, i) => {
    const line = { text: l.slice(1), new: start + i };
    return l.startsWith("+") ? { ...line, kind: "add" as const } : { ...line, kind: "context" as const, old: old++ };
  });
  const added = lines.length - (old - start);
  const hunk = { oldStart: start, oldLines: old - start, newStart: start, newLines: lines.length, section: "", lines };
  return { path, status: "modified", binary: false, added, removed: 0, blob: path, hunks: [hunk] };
}
const review = {
  ...allocator,
  pullDiffs: [
    ...(allocator.pullDiffs ?? []),
    changed(
      "src/Orchard.Api/Storage/CoolRoom.cs",
      12,
      ` public sealed class CoolRoom
 {
     private readonly int _capacity;
+    private int _held;
+
+    /// <summary>How many crates the room still has space for.</summary>
+    public int Space => _capacity - _held;
 
     public string Name { get; }`,
    ),
    changed(
      "tests/Orchard.Tests/CrateAllocatorTests.cs",
      41,
      `     [Fact]
+    public async Task Skips_a_full_room()
+    {
+        var full = Room(space: 0);
+        var room = Room(space: 96);
+        var result = await Allocate(full, room);
+        Assert.All(result.Booked, b => Assert.Equal(room, b.Room));
+    }`,
    ),
  ],
};

const now = Date.now();
const MIN = 60_000;
const session = (id: string, title: string) => ({
  ...{ id, title, cwd: "/Users/me/work/shop-web", state: "running" as const, startedAt: now },
});
const pane = (id: string, tab: string) => ({ kind: "pane" as const, id, tabs: [tab], active: tab });
/** The cart's session, and beside it for FN-two one with a short turn. */
const sessions = (beside: boolean): BridgeData => ({
  ...{ past: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  sessions: [session("1", "Cart total rounding"), session("2", "Receipt email")],
  said: {
    1: [cartHello(now, false)],
    2: [
      {
        ...cartHello(now, false),
        messages: [
          {
            ...{ id: "m", role: "user" },
            parts: [{ type: "text", content: "Show the VAT of each line on the receipt email." }],
            metadata: { mvTurn: { startedAt: now - 15 * MIN, endedAt: now - 10 * MIN, end: "done" } },
          },
          {
            ...{ id: "n", role: "assistant" },
            parts: [
              { type: "text", content: "Each line on the receipt now says its VAT, and the total stands under them." },
            ],
          },
        ],
      },
    ],
  },
  ...(beside && {
    workspaces: [
      {
        id: "w1",
        root: { kind: "split", id: "s", dir: "row", ratio: 0.5, a: pane("p1", "1"), b: pane("p2", "2") },
        focus: "1",
      },
    ],
  }),
});

/** The cart's session with a first turn whose question goes on for longer than its fold shows, and a surface beside it. */
function longSession(): BridgeData {
  const { surface } = parseAndValidateSurface('surface "receipt" title="Receipt" slot=stage { text "Three lines" }');
  if (!surface) throw new Error("The surface doesn't parse");
  const opened = { type: "chunk", chunk: { type: "CUSTOM", name: SURFACE_EVENTS.OPEN, timestamp: now } };
  const value = { id: "receipt", rev: 1, surface, summary: extractSurfaceSummary(surface), data: {}, openedAt: now };
  const hello = cartHello(now, false);
  const long = `${"The receipt lists each line of the order. ".repeat(30)}The last crate is dented.`;
  const [first, ...rest] = hello.messages;
  const messages = [{ ...first, parts: [{ type: "text", content: long }] }, ...rest];
  const stage = { ...opened, chunk: { ...opened.chunk, value: { ...value, asker: { kind: "main" } } } };
  return { ...sessions(false), said: { 1: [{ ...hello, messages }, stage] } };
}

/** Puts the build's picture beside the board's. */
async function compare(page: Page, name: string) {
  await drawn(page);
  mkdirSync(resolve(out, "build"), { recursive: true });
  const build = await page.screenshot({ path: resolve(out, "build", `${name}.png`) });
  await sideBySide(page, name, readFileSync(resolve(boards, `${name}.png`)), build, resolve(out, `${name}.png`));
}

describe.each(["mocha", "latte"] as const)("the find box in %s", (mode) => {
  it.each(["chat", "none", "two"])("stands over a session as FN-%s has it", async (board) => {
    const page = await openWindow(mode, "mac", sessions(board === "two"));
    await page.keyboard.press("Meta+1");
    await page.getByText("Stripe amounts").first().waitFor();
    await page.keyboard.press("Meta+f");
    await page.keyboard.type(board === "none" ? "discount" : "vat");
    // The first three are in the turns that are folded over what is read.
    const count = page.locator(".kd-find-count");
    await expect.poll(() => count.textContent()).toMatch(board === "none" ? /^No matches$/ : /^4 of \d+$/);
    await compare(page, `FN-${board}-${mode}`);
  });

  it("stands at the diffs' top right as FN-diff has it, and goes to a match out of sight", async () => {
    const { page } = await open(mode, "mac", review);
    // From the file's top: find starts at the cursor.
    await page.keyboard.press("g");
    await page.keyboard.press("g");
    await page.keyboard.press("Meta+f");
    await page.keyboard.type("room");
    const count = page.locator(".kd-find-count");
    await expect.poll(() => count.textContent()).toMatch(/ of 2\d$/);
    await page.keyboard.press("Shift+Enter");
    const now = () =>
      page.evaluate(() => {
        const [range] = [...((CSS.highlights.get("kd-found-now") as Iterable<Range> | undefined) ?? [])];
        const box = document.querySelector(".kd-find")?.getBoundingClientRect();
        const pane = document.querySelector(".kd-review-diffs")?.getBoundingClientRect();
        const at = range?.getBoundingClientRect();
        if (!at || !box || !pane) return null;
        return {
          text: String(range),
          file: range?.startContainer.parentElement?.closest("article")?.dataset.path,
          inSight: at.top >= box.bottom && at.bottom <= pane.bottom,
          box: { width: box.width, top: box.top - pane.top, right: pane.right - box.right },
        };
      });
    await expect
      .poll(now)
      .toMatchObject({ text: "Room", file: "tests/Orchard.Tests/CrateAllocatorTests.cs", inSight: true });
    expect((await now())?.box).toEqual({ width: 416, top: 12, right: 16 });
    await page.keyboard.press("Enter");
    await expect.poll(() => count.textContent()).toMatch(/^1 of /);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await compare(page, `FN-diff-${mode}`);
  });
});

describe("the find box over a session's stage", () => {
  it("opens a folded turn and the message in it that cuts a match off, clear of the stage, in a narrow window too", async () => {
    const page = await openWindow("mocha", "mac", longSession());
    await page.keyboard.press("Meta+1");
    await page.locator(".kd-session-stage-pane").waitFor();
    await page.keyboard.press("Meta+f");
    await page.keyboard.type("dented");
    const places = () =>
      page.evaluate(() => {
        const [found] = [...((CSS.highlights.get("kd-found-now") as Iterable<StaticRange> | undefined) ?? [])];
        if (!found) return null;
        const match = document.createRange();
        match.setStart(found.startContainer, found.startOffset);
        match.setEnd(found.endContainer, found.endOffset);
        const rect = (part: string) => document.querySelector(part)?.getBoundingClientRect();
        const [at, box, chat] = [match.getBoundingClientRect(), rect(".kd-find"), rect(".kd-session-chat")];
        const fold = match.startContainer.parentElement?.closest("[data-folded]");
        if (!at || !box || !chat) return null;
        return {
          cut: fold !== null,
          inSight: at.top > box.bottom && at.bottom < chat.bottom,
          right: chat.right - box.right,
        };
      });
    await expect.poll(places).toEqual({ cut: false, inSight: true, right: 16 });
    // The stage goes under the chat.
    await page.setViewportSize({ width: 780, height: 900 });
    await expect.poll(async () => (await places())?.right).toBe(16);
    expect(await page.locator(".kd-find").evaluate((el) => el.clientHeight)).toBeLessThan(60);
  });
});
