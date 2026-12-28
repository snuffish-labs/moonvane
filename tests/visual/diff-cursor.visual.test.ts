import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { DRAFT, PATH } from "../../src/renderer/example/diff-data.js";
import { cursorOn, cursorPlace, diffPages, dragOver, highlighted, lineWith, placeOf } from "./diff-page.js";

/** The cursor in a review's code: a read-only text field over the real view, in a real browser (DX5, decision 0075). */
const open = diffPages(4190);

/** Line 37: twelve spaces, then `var room = await _rooms.ColdestWithSpaceAsync(pallet.Length, ct);`. */
const LINE = "ColdestWithSpaceAsync(pallet.Length, ct)";
const END = 78;

const codeOf = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll(".kd-review-lines .kd-diff-code")].map((c) => c.textContent));

const focused = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    return el?.getAttribute("aria-label") ?? el?.textContent ?? "";
  });

/** Opens the review unwrapped, with the cursor before `await` on line 37, at column 24. */
async function onLine37(os: "mac" | "windows" = "mac") {
  const { page, article } = await open("mocha", os);
  await cursorOn(article, 37);
  await page.keyboard.press("w");
  await article.locator(".kd-review-lines").evaluate((el) => el.scrollTo(0, 0));
  const click = async () => {
    const { left, y } = await placeOf(lineWith(article, LINE, "add"), "await");
    await page.mouse.click(left + 1, y);
  };
  await click();
  await expect.poll(() => cursorPlace(page)).toBe("Ln 37, Col 24");
  return { page, article, click };
}

const mode = (page: Page) => page.evaluate(() => document.querySelector(".kd-mode")?.textContent);
const keyRow = (page: Page) => page.evaluate(() => document.querySelector(".kd-keys-bar-hints")?.textContent);
/** The lines a key just went to, by their numbers. */
const landed = (page: Page) =>
  page.evaluate(() => [...document.querySelectorAll<HTMLElement>("[data-landed]")].map((row) => row.dataset.at));

describe("the cursor in a review's code", () => {
  it("goes where a click is, and the status bar says its line, its column and how much is selected", async () => {
    const { page, article } = await onLine37();
    await page.keyboard.press("Shift+ArrowRight");
    await page.keyboard.press("Shift+ArrowRight");
    await expect.poll(() => cursorPlace(page)).toBe("Ln 37, Col 26 · 2 selected");
    await cursorOn(article, 25, "old");
    await expect.poll(() => cursorPlace(page)).toBe("old line 25, Col 1");
    await page.getByRole("button", { name: /^Finish review/ }).focus();
    await expect.poll(() => cursorPlace(page)).toBeNull();
    await page.close();
  });

  // Playwright's keys on Linux go through the same editing commands as on Windows. Ctrl+→ stops after a word here and
  // before the next one on Windows, so both are taken.
  it("moves and selects with the Windows chords", async () => {
    const { page, click } = await onLine37("windows");
    const press = async (chord: string) => {
      await click();
      await expect.poll(() => cursorPlace(page)).toBe("Ln 37, Col 24");
      await page.keyboard.press(chord);
    };
    const landings: [string, string][] = [
      ["ArrowRight", "Ln 37, Col 25"],
      ["ArrowLeft", "Ln 37, Col 23"],
      ["ArrowUp", "old line 25, Col 24"],
      ["Control+ArrowLeft", "Ln 37, Col 22"],
      ["Home", "Ln 37, Col 1"],
      ["End", `Ln 37, Col ${END}`],
      ["Control+Home", "Ln 15, Col 1"],
      ["Control+End", "Ln 51, Col 2"],
      ["Shift+Home", "Ln 37, Col 1 · 23 selected"],
      ["Shift+End", `Ln 37, Col ${END} · ${END - 24} selected`],
      ["Shift+ArrowDown", "Ln 38, Col 24"],
      ["Control+Shift+Home", "Ln 15, Col 1"],
      ["Control+Shift+End", "Ln 51, Col 2"],
    ];
    for (const [chord, place] of landings) {
      await press(chord);
      await expect.poll(() => cursorPlace(page), { message: chord }).toContain(place);
    }
    await press("Control+ArrowRight");
    await expect.poll(() => cursorPlace(page)).toMatch(/^Ln 37, Col (29|30)$/);
    await page.close();
  });

  // Chromium on a Mac gives a key to the page with the editing command macOS bound to it. This test runs on Linux, so
  // it names the command itself: that the field obeys them is tested, that macOS sends them is not.
  it("moves and selects with the Mac chords", async () => {
    const { page, click } = await onLine37();
    const cdp = await page.context().newCDPSession(page);
    const [ALT, META, SHIFT] = [1, 4, 8];
    const press = async (key: string, modifiers: number, command: string) => {
      await click();
      await expect.poll(() => cursorPlace(page)).toBe("Ln 37, Col 24");
      const event = { key, code: key, modifiers };
      await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...event, commands: [command] });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
    };
    const chords: [string, number, string, string][] = [
      ["ArrowLeft", ALT, "moveWordLeft", "Ln 37, Col 22"],
      ["ArrowRight", ALT, "moveWordRight", "Ln 37, Col 29"],
      ["ArrowLeft", META, "moveToLeftEndOfLine", "Ln 37, Col 1"],
      ["ArrowRight", META, "moveToRightEndOfLine", `Ln 37, Col ${END}`],
      ["ArrowUp", META, "moveToBeginningOfDocument", "Ln 15, Col 1"],
      ["ArrowDown", META, "moveToEndOfDocument", "Ln 51, Col 2"],
      ["ArrowLeft", ALT | SHIFT, "moveWordLeftAndModifySelection", "Ln 37, Col 22 · 2 selected"],
      ["ArrowRight", ALT | SHIFT, "moveWordRightAndModifySelection", "Ln 37, Col 29 · 5 selected"],
      ["ArrowLeft", META | SHIFT, "moveToLeftEndOfLineAndModifySelection", "Ln 37, Col 1 · 23 selected"],
      ["ArrowRight", META | SHIFT, "moveToRightEndOfLineAndModifySelection", `· ${END - 24} selected`],
      ["ArrowUp", META | SHIFT, "moveToBeginningOfDocumentAndModifySelection", "Ln 15, Col 1 · "],
      ["ArrowDown", META | SHIFT, "moveToEndOfDocumentAndModifySelection", "Ln 51, Col 2 · "],
    ];
    for (const [key, modifiers, command, place] of chords) {
      await press(key, modifiers, command);
      await expect.poll(() => cursorPlace(page), { message: command }).toContain(place);
    }
    await page.close();
  });

  it("keeps its column over a draft comment and a suggestion, up and down, and selects past them", async () => {
    const { page } = await onLine37();
    for (const at of ["Ln 38, Col 24", "Ln 39, Col 14"]) {
      await page.keyboard.press("ArrowDown");
      await expect.poll(() => cursorPlace(page)).toBe(at);
    }
    for (const at of ["Ln 40, Col 24", "Ln 41, Col 24", "Ln 42, Col 14"]) {
      await page.keyboard.press("ArrowDown");
      await expect.poll(() => cursorPlace(page)).toBe(at);
    }
    for (let up = 0; up < 5; up++) await page.keyboard.press("ArrowUp");
    await expect.poll(() => cursorPlace(page)).toBe("Ln 37, Col 24");
    await page.keyboard.press("Shift+ArrowDown");
    await expect.poll(() => cursorPlace(page)).toContain("Ln 38, Col 24");
    await page.keyboard.press("Control+c");
    const copied = "await _rooms.ColdestWithSpaceAsync(pallet.Length, ct);\n            if (room is";
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(copied);
    await page.close();
  });

  it("lets nothing write in the lines: not typing, the clipboard, a drop or an input method", async () => {
    const { page, article, click } = await onLine37();
    const before = await codeOf(page);
    const cdp = await page.context().newCDPSession(page);
    const composes = async () => {
      await cdp.send("Input.imeSetComposition", { text: "ka", selectionStart: 2, selectionEnd: 2 });
      expect(await codeOf(page)).not.toEqual(before);
      await cdp.send("Input.insertText", { text: "か" });
    };
    for (const key of ["q", "Backspace", "Delete", "Space", "Control+x", "Control+v", "Control+z"])
      await page.keyboard.press(key);
    await cdp.send("Input.insertText", { text: "typed" });
    expect(await codeOf(page)).toEqual(before);
    // The cursor stays in the code while the review around it has the focus, and typing would still go to it.
    await article.evaluate((el: HTMLElement) => el.focus());
    await page.keyboard.press("q");
    await composes();
    await expect.poll(() => codeOf(page)).toEqual(before);
    await article.locator(".kd-diff-code", { hasText: "SoftFruit" }).first().dblclick();
    for (const key of ["Control+x", "Delete", "Control+v"]) await page.keyboard.press(key);
    expect(await codeOf(page)).toEqual(before);
    // Everything selected, where the selection can end on no line.
    await page.keyboard.press("Control+a");
    for (const key of ["q", "Backspace", "Control+x", "Control+v"]) await page.keyboard.press(key);
    expect(await codeOf(page)).toEqual(before);
    await composes();
    await expect.poll(() => codeOf(page)).toEqual(before);
    expect(await article.locator(".kd-review-lines").innerText()).not.toContain("か");
    await article.locator(".kd-diff-code", { hasText: "SoftFruit" }).first().dblclick();
    // The word selected, dragged onto another line.
    const word = await page.evaluate(() => {
      const { x, y, width, height } = (getSelection() as Selection).getRangeAt(0).getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2 };
    });
    await dragOver(page, word, { x: word.x, y: word.y + 60 });
    expect(await codeOf(page)).toEqual(before);

    // An input method writes before it can be refused, so the lines are drawn again and the cursor put back.
    await click();
    await composes();
    await expect.poll(() => codeOf(page)).toEqual(before);
    await expect.poll(() => cursorPlace(page)).toBe("Ln 37, Col 24");
    await page.keyboard.press("Shift+ArrowUp");
    await page.keyboard.press("Shift+ArrowUp");
    await composes();
    await expect.poll(() => codeOf(page)).toEqual(before);
    await page.close();
  });

  it("leaves typing, pasting and an input method to a comment's own box between the lines", async () => {
    const { page } = await onLine37();
    const before = await codeOf(page);
    const cdp = await page.context().newCDPSession(page);
    await page.keyboard.press("Enter");
    const box = page.getByRole("textbox", { name: `Comment on ${PATH} line 37` });
    await page.keyboard.type("Why v?");
    await cdp.send("Input.imeSetComposition", { text: "ka", selectionStart: 2, selectionEnd: 2 });
    await cdp.send("Input.insertText", { text: "か" });
    await page.keyboard.press("Shift+Home");
    await page.keyboard.press("Control+c");
    await page.keyboard.press("End");
    await page.keyboard.press("Control+v");
    expect(await box.innerText()).toBe("Why v?かWhy v?か");
    expect(await codeOf(page)).toEqual(before);
    await page.close();
  });

  it("is left with ⇥ for the next control and ⇧⇥ for the one before, counted from its line", async () => {
    const { page, article, click } = await onLine37();
    await page.keyboard.press("Tab");
    // The draft under the line.
    const own = article.locator(".kd-review-span", { hasText: DRAFT });
    expect(await own.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    await click();
    await page.keyboard.press("Shift+Tab");
    expect(await focused(page)).toBe("Show 14 unchanged lines");
    // A comment you are writing under a line comes before its buttons.
    await click();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("c");
    const box = article.getByRole("textbox", { name: `Comment on ${PATH} line 38` });
    await box.and(page.locator(".kd-prose")).waitFor();
    await click();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Tab");
    expect(await box.evaluate((el) => el === document.activeElement)).toBe(true);
    await page.close();
  });

  it("stays through Wrap and an opened gap, and V folds the file without dropping the keys", async () => {
    const { page, article } = await onLine37();
    await page.keyboard.press("Shift+End");
    const place = `Ln 37, Col ${END} · ${END - 24} selected`;
    await page.keyboard.press("w");
    await expect.poll(() => cursorPlace(page)).toBe(place);
    // Pressed by a script, which leaves the focus where it is.
    await article.getByRole("button", { name: "Show 14 unchanged lines" }).evaluate((b: HTMLElement) => b.click());
    await article.locator('[data-line="1"]').waitFor();
    await expect.poll(() => cursorPlace(page)).toBe(place);
    await page.keyboard.press("v");
    await expect.poll(() => focused(page)).toBe(PATH);
    await page.keyboard.press("v");
    await expect.poll(() => cursorPlace(page)).toMatch(/^Ln 1, Col 1$/);
    await page.close();
  });

  it("is a read-only text of several lines to a screen reader, which hears what was added and removed", async () => {
    const { page } = await onLine37();
    const cdp = await page.context().newCDPSession(page);
    type Node = {
      nodeId: string;
      ignored: boolean;
      role?: { value: string };
      name?: { value: string };
      description?: { value: string };
      childIds?: string[];
      properties?: { name: string; value: { value: unknown } }[];
    };
    const { nodes } = (await cdp.send("Accessibility.getFullAXTree")) as unknown as { nodes: Node[] };
    const byId = new Map(nodes.map((n) => [n.nodeId, n]));
    const field = nodes.find((n) => n.role?.value === "textbox" && n.name?.value === `Lines of ${PATH}`);
    const has = Object.fromEntries((field?.properties ?? []).map((p) => [p.name, p.value.value]));
    expect(has).toMatchObject({ multiline: true, focused: true });
    // Said in words: Chromium gives `readonly: false` for whatever is contenteditable, whatever its aria-readonly.
    expect(field?.description?.value).toBe("Read-only");
    const said = (id: string): string => {
      const node = byId.get(id);
      if (node?.role?.value === "StaticText") return node.name?.value ?? "";
      return (node?.childIds ?? []).map(said).join("");
    };
    const text = said(field?.nodeId ?? "");
    expect(text).toContain("added:             var room = await");
    expect(text).toContain("removed:             var room = await");
    // The numbers are drawn and not said, as they are not in the text the cursor goes through.
    expect(text).not.toMatch(/37\s*(added|var)/);
    await page.close();
  });
});

describe("the review's keys from the cursor", () => {
  it("comments on the lines selected, marks their code in the file, and puts the cursor back", async () => {
    const { page, article } = await onLine37();
    expect(await mode(page)).toBe("NORMAL");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    await expect.poll(() => cursorPlace(page)).toContain("Ln 39, Col 14");
    await expect.poll(() => mode(page)).toBe("VISUAL");
    expect(await keyRow(page)).toBe("Ccomment on the selection⌘CcopyEsclet go");
    // It stands under where the selection ends.
    const comment = await page.getByRole("button", { name: /^Comment ?C$/ }).boundingBox();
    const end = await article.locator('.kd-review-row[data-side="new"][data-at="39"] .kd-diff-code').boundingBox();
    if (!comment || !end) throw new Error("Not shown");
    expect(comment.y - (end.y + end.height)).toBeGreaterThanOrEqual(0);
    expect(comment.y - (end.y + end.height)).toBeLessThan(6);
    await page.keyboard.press("c");
    await article.getByRole("textbox", { name: `Comment on ${PATH} lines 37–39` }).waitFor();
    await expect.poll(() => mode(page)).toBe("INSERT");
    const code = [`await _rooms.${LINE};`, "if (room is null)", "{"];
    expect(await highlighted(page, "kd-commenting")).toEqual(code);
    await page.keyboard.type("Skip it instead.");
    await page.keyboard.press("Meta+Enter");
    await expect.poll(() => cursorPlace(page)).toBe("Ln 39, Col 14");
    expect(await mode(page)).toBe("NORMAL");
    const card = article.getByRole("article").filter({ hasText: "Skip it instead." });
    expect(await card.textContent()).not.toContain("room is null");
    expect(await highlighted(page, "kd-commented")).toEqual(code);
    expect(await highlighted(page, "kd-commenting")).toEqual([]);
    await card.hover();
    expect(await highlighted(page, "kd-commenting")).toEqual(code);
    await page.mouse.move(5, 5);
    await card.getByRole("button", { name: "Discard" }).focus();
    expect(await highlighted(page, "kd-commenting")).toEqual(code);
    await page.keyboard.press("Enter");
    expect(await highlighted(page, "kd-commented")).toEqual([]);
    await expect.poll(() => cursorPlace(page)).toBe("Ln 39, Col 14");
    await page.close();
  });

  it("comments on the cursor's line with C, and puts the cursor back on Esc", async () => {
    const { page, article } = await onLine37();
    await page.keyboard.press("c");
    await article.getByRole("textbox", { name: `Comment on ${PATH} line 37` }).waitFor();
    await page.keyboard.press("Escape");
    await expect.poll(() => cursorPlace(page)).toBe("Ln 37, Col 24");
    await page.close();
  });

  it("lets a selection go with Esc before it leaves zen", async () => {
    const { page } = await onLine37();
    await page.keyboard.press("Shift+Z");
    const zen = page.getByRole("button", { name: /^Leave zen/ });
    await zen.waitFor();
    await page.keyboard.press("Shift+ArrowDown");
    await expect.poll(() => mode(page)).toBe("VISUAL");
    await page.keyboard.press("Escape");
    await expect.poll(() => mode(page)).toBe("NORMAL");
    expect(await zen.isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    await zen.waitFor({ state: "hidden" });
    await expect.poll(() => cursorPlace(page)).toMatch(/^Ln 38, /);
    await page.close();
  });

  it("moves with N, the motions, gg and G, and lights the line it went to for a moment", async () => {
    const { page } = await onLine37();
    const goes = async (keys: string, place: string) => {
      for (const key of keys) await page.keyboard.press(key);
      await expect.poll(() => cursorPlace(page), { message: keys }).toBe(place);
      expect(await landed(page), keys).toEqual([/\d+(?=,)/.exec(place)?.[0]]);
    };
    await goes("n", "Ln 41, Col 17");
    await goes("gg", "Ln 15, Col 9");
    await goes("]c", "Ln 18, Col 5");
    await goes("]s", "Ln 41, Col 17");
    await goes("G", "Ln 51, Col 1");
    await expect.poll(() => landed(page)).toEqual([]);
    // It stands lit where motion is reduced, as in these tests, and fades out elsewhere, for as long.
    const plays = async () => {
      await goes("gg", "Ln 15, Col 9");
      return page.evaluate(() =>
        document.getAnimations().map((a) => [(a as CSSAnimation).animationName, a.effect?.getTiming().duration]),
      );
    };
    expect(await plays()).toContainEqual(["kd-line-lit", 600]);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    expect(await plays()).toContainEqual(["kd-line-landed", 600]);
    await page.close();
  });
});
