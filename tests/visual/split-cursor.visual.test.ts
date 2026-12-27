import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { PATH } from "../../src/renderer/example/diff-data.js";
import { cursorPlace, diffPages, dragOver, highlighted, placeOf } from "./diff-page.js";

/** The cursor in the split view: one side of it is open at a time, and nothing crosses to the other (DX8). */
const open = diffPages(4191);

type Side = "old" | "new";
/** The changed line the tests start on, `var room = await …`, with the cursor before `await` at column 24. */
const START = { old: "old line 25", new: "Ln 37" };
/** How far that line runs, and the first line and the last. */
const REACH = {
  old: { end: 74, first: "old line 15", last: "old line 37", up: "old line 24, Col 10", down: "old line 26, Col 24" },
  new: { end: 78, first: "Ln 15", last: "Ln 51", up: "Ln 36, Col 10", down: "Ln 38, Col 24" },
};

const codeOf = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll(".kd-review-lines .kd-diff-code")].map((c) => c.textContent));

/** Opens the review in Split, wide enough that no line wraps, with the cursor on the line the tests start on. */
async function inSplit(side: Side, os: "mac" | "windows" = "mac") {
  const { page, article } = await open("mocha", os);
  await page.setViewportSize({ width: 2400, height: 1100 });
  await page.getByRole("button", { name: "Split" }).click();
  await article.locator("[data-split]").first().waitFor();
  /** A line by its number on one side. */
  const line = (no: number, on: Side = side) =>
    article.locator(`.kd-review-row:has(.kd-diff-line[data-${on}="${no}"])`);
  const click = async () => {
    const { left, y } = await placeOf(line(side === "old" ? 25 : 37), "await");
    await page.mouse.click(left + 1, y);
    await expect.poll(() => cursorPlace(page)).toBe(`${START[side]}, Col 24`);
  };
  await click();
  return { page, article, line, click };
}

describe.each(["old", "new"] as const)("the cursor on Split's %s side", (side) => {
  const { end, first, last, up, down } = REACH[side];
  const at = START[side];

  it("moves and selects with the Windows chords, and never leaves its side", async () => {
    const { page, click } = await inSplit(side, "windows");
    const landings: [string, string][] = [
      ["ArrowRight", `${at}, Col 25`],
      ["ArrowLeft", `${at}, Col 23`],
      ["ArrowUp", up],
      ["ArrowDown", down],
      ["Control+ArrowLeft", `${at}, Col 22`],
      ["Home", `${at}, Col 1`],
      ["End", `${at}, Col ${end}`],
      ["Control+Home", `${first}, Col 1`],
      ["Control+End", `${last}, Col 2`],
      ["Shift+Home", `${at}, Col 1 · 23 selected`],
      ["Shift+End", `${at}, Col ${end} · ${end - 24} selected`],
      ["Shift+ArrowDown", down],
      ["Control+Shift+Home", `${first}, Col 1 · `],
      ["Control+Shift+End", `${last}, Col 2 · `],
    ];
    for (const [chord, place] of landings) {
      await click();
      await page.keyboard.press(chord);
      await expect.poll(() => cursorPlace(page), { message: chord }).toContain(place);
    }
    // Past a line's end is the start of the next one on the same side, not of the one beside it.
    await click();
    await page.keyboard.press("End");
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => cursorPlace(page)).toBe(down.replace("Col 24", "Col 1"));
    await page.keyboard.press("ArrowLeft");
    await expect.poll(() => cursorPlace(page)).toBe(`${at}, Col ${end}`);
    await page.close();
  });

  // As in diff-cursor.visual.test.ts: on Linux, so the test names the editing command macOS binds to each chord.
  it("moves and selects with the Mac chords", async () => {
    const { page, click } = await inSplit(side);
    const cdp = await page.context().newCDPSession(page);
    const [ALT, META, SHIFT] = [1, 4, 8];
    const chords: [string, number, string, string][] = [
      ["ArrowRight", ALT, "moveWordRight", `${at}, Col 29`],
      ["ArrowRight", META, "moveToRightEndOfLine", `${at}, Col ${end}`],
      ["ArrowUp", META, "moveToBeginningOfDocument", `${first}, Col 1`],
      ["ArrowDown", META, "moveToEndOfDocument", `${last}, Col 2`],
      ["ArrowRight", ALT | SHIFT, "moveWordRightAndModifySelection", `${at}, Col 29 · 5 selected`],
      ["ArrowUp", META | SHIFT, "moveToBeginningOfDocumentAndModifySelection", `${first}, Col 1 · `],
      ["ArrowDown", META | SHIFT, "moveToEndOfDocumentAndModifySelection", `${last}, Col 2 · `],
    ];
    for (const [key, modifiers, command, place] of chords) {
      await click();
      const event = { key, code: key, modifiers };
      await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...event, commands: [command] });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
      await expect.poll(() => cursorPlace(page), { message: command }).toContain(place);
    }
    await page.close();
  });

  it("lets nothing write in the lines", async () => {
    const { page, click } = await inSplit(side);
    const before = await codeOf(page);
    const cdp = await page.context().newCDPSession(page);
    for (const key of ["q", "Backspace", "Delete", "Control+x", "Control+v"]) await page.keyboard.press(key);
    expect(await codeOf(page)).toEqual(before);
    await click();
    await cdp.send("Input.imeSetComposition", { text: "ka", selectionStart: 2, selectionEnd: 2 });
    expect(await codeOf(page)).not.toEqual(before);
    await cdp.send("Input.insertText", { text: "か" });
    await expect.poll(() => codeOf(page)).toEqual(before);
    await expect.poll(() => cursorPlace(page)).toBe(`${at}, Col 24`);
    await page.close();
  });

  it("is the one side a screen reader is given, by name", async () => {
    const { page } = await inSplit(side);
    const cdp = await page.context().newCDPSession(page);
    type Node = { nodeId: string; role?: { value: string }; name?: { value: string }; childIds?: string[] };
    const { nodes } = (await cdp.send("Accessibility.getFullAXTree")) as unknown as { nodes: Node[] };
    const byId = new Map(nodes.map((n) => [n.nodeId, n]));
    const name = `${side === "old" ? "Old" : "New"} lines of ${PATH}`;
    const field = nodes.find((n) => n.role?.value === "textbox" && n.name?.value === name);
    const said = (id: string): string => {
      const node = byId.get(id);
      if (node?.role?.value === "StaticText") return node.name?.value ?? "";
      return (node?.childIds ?? []).map(said).join("");
    };
    const text = said(field?.nodeId ?? "");
    expect(text.includes("removed:         var pallets")).toBe(side === "old");
    expect(text.includes("added:         var pallets")).toBe(side === "new");
    // A kept line stands on both sides and is read once.
    expect(text.split("foreach").length).toBe(2);
    await page.close();
  });
});

describe("the split view's two sides", () => {
  it("keep a selection to the side it started on, dragged across or taken whole, and copy that side alone", async () => {
    const { page, line } = await inSplit("old");
    const from = await placeOf(line(25), "await");
    const to = await placeOf(line(39, "new"), "{");
    await dragOver(page, { x: from.left, y: from.y }, to);
    await expect.poll(() => cursorPlace(page)).toContain("old line 27, Col 14 · ");
    const copied = async () => {
      await page.keyboard.press("Control+c");
      return page.evaluate(() => navigator.clipboard.readText());
    };
    expect(await copied()).toBe(
      "await _rooms.ColdestWithSpaceAsync(pallet.Length);\n            if (room is null)\n            {",
    );
    // The new side's selection stays there as well.
    const back = await placeOf(line(37, "new"), "await");
    await dragOver(page, { x: back.left, y: back.y }, await placeOf(line(20), "Chunk"));
    await expect.poll(() => cursorPlace(page)).toContain("Ln 32, Col 1 · ");
    expect(await copied()).not.toContain("Chunk(40)");
    for (const [no, side, own, other] of [
      [25, "old", "Chunk(40)", "MaxCratesPerPallet)"],
      [37, "new", "MaxCratesPerPallet)", "Chunk(40)"],
    ] as const) {
      const { left, y } = await placeOf(line(no, side), "await");
      await page.mouse.click(left, y);
      await page.keyboard.press("Control+a");
      const all = await copied();
      expect(all).toContain(own);
      expect(all).not.toContain(other);
    }
    await page.close();
  });

  it("are left for each other with ⇥ and ⇧⇥, at the same line", async () => {
    const { page, article, line } = await inSplit("old");
    await page.keyboard.press("Tab");
    await expect.poll(() => cursorPlace(page)).toMatch(/^Ln 37, /);
    await page.keyboard.press("Shift+Tab");
    await expect.poll(() => cursorPlace(page)).toMatch(/^old line 25, /);
    // From the new side ⇥ goes on to the draft under the line.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    expect(await article.locator(".kd-review-draft").evaluate((el) => el.contains(document.activeElement))).toBe(true);
    // Nothing stands beside line 20 on the old side: the nearest line does.
    const { left, y } = await placeOf(line(20, "new"), "never");
    await page.mouse.click(left, y);
    await page.keyboard.press("Shift+Tab");
    await expect.poll(() => cursorPlace(page)).toMatch(/^old line 18, /);
    await page.close();
  });

  it("take a comment on their own lines, marked there, and give the cursor back", async () => {
    const { page, article } = await inSplit("old");
    await page.keyboard.press("Shift+ArrowUp");
    await page.keyboard.press("Shift+End");
    await page.keyboard.press("Escape");
    await expect.poll(() => cursorPlace(page)).toBe("old line 24, Col 10");
    // A kept line takes a comment as the pull request has it now, whichever side the cursor is on.
    await page.keyboard.press("c");
    await article.getByRole("textbox", { name: `Comment on ${PATH} line 36` }).waitFor();
    await page.keyboard.press("Escape");
    await expect.poll(() => cursorPlace(page)).toBe("old line 24, Col 10");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Home");
    await page.keyboard.press("Shift+End");
    await expect.poll(() => cursorPlace(page)).toContain("73 selected");
    await page.keyboard.press("c");
    await article.getByRole("textbox", { name: `Comment on ${PATH} line 25` }).waitFor();
    const code = "            var room = await _rooms.ColdestWithSpaceAsync(pallet.Length);";
    expect((await highlighted(page, "kd-commenting")).join("").trim()).toBe(code.trim());
    await page.keyboard.type("Pass the token on.");
    await page.keyboard.press("Meta+Enter");
    await expect.poll(() => cursorPlace(page)).toBe(`old line 25, Col ${REACH.old.end}`);
    // Its card is the old side's, though the new side has one under the same pair of lines.
    const card = article.getByRole("article").filter({ hasText: "Pass the token on." });
    await card.getByRole("button", { name: "Discard" }).focus();
    await page.keyboard.press("[");
    await page.keyboard.press("c");
    await expect.poll(() => cursorPlace(page)).toBe("old line 18, Col 5");
    await page.close();
  });

  it("mark the other uses of a name, but not the one use an unchanged line shows twice", async () => {
    const { page, line } = await inSplit("old");
    const uses = (word: string) =>
      expect.poll(() => highlighted(page, "kd-name-uses").then((all) => all.filter((use) => use === word).length));
    const on = async (no: number, word: string) => {
      const { x, y } = await placeOf(line(no), word);
      await page.mouse.click(x, y);
      await expect.poll(() => cursorPlace(page)).toContain(`old line ${no}`);
    };
    await on(21, "pallets");
    await uses("pallets").toBeGreaterThan(2);
    await on(35, "Complete");
    await uses("Complete").toBe(0);
    await page.close();
  });

  it("keep the cursor on its side through the motions, an opened gap and Wrap's other view", async () => {
    const { page, article } = await inSplit("old");
    const goes = async (keys: string, place: string) => {
      for (const key of keys) await page.keyboard.press(key);
      await expect.poll(() => cursorPlace(page), { message: keys }).toBe(place);
    };
    await goes("G", "old line 37, Col 1");
    await goes("gg", "old line 15, Col 9");
    await goes("]c", "old line 18, Col 5");
    // A suggestion stands under a line of the new side, so the cursor goes there.
    await goes("n", "Ln 41, Col 17");
    await goes("gg", "Ln 15, Col 9");
    await page.keyboard.press("Shift+Tab");
    await article.getByRole("button", { name: "Show 14 unchanged lines" }).evaluate((b: HTMLElement) => b.click());
    await article.locator('[data-line="1"]').waitFor();
    await expect.poll(() => cursorPlace(page)).toBe("old line 15, Col 9");
    await goes("gg", "old line 1, Col 1");
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => cursorPlace(page)).toBe("old line 2, Col 1");
    // In the unified view the cursor goes through both sides' lines again.
    await page.getByRole("button", { name: "Unified" }).click();
    await article.locator("[data-split]").first().waitFor({ state: "detached" });
    expect(await article.getByRole("textbox", { name: `Lines of ${PATH}` }).count()).toBe(1);
    expect(await article.locator('.kd-review-row[contenteditable="false"]').count()).toBe(0);
    await page.close();
  });
});
