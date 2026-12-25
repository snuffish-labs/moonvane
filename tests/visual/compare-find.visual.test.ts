import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { FileDiff } from "@moonvane/core";
import { describe, expect, it } from "vitest";
import { allocator } from "./diff-data.js";
import { diffPages } from "./diff-page.js";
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

describe.each(["mocha", "latte"] as const)("the find box in %s", (mode) => {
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
    await drawn(page);
    mkdirSync(resolve(out, "build"), { recursive: true });
    const name = `FN-diff-${mode}`;
    const build = await page.screenshot({ path: resolve(out, "build", `${name}.png`) });
    await sideBySide(page, name, readFileSync(resolve(boards, `${name}.png`)), build, resolve(out, `${name}.png`));
  });
});
