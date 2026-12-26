import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Locator, Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { yoursHello } from "../../src/renderer/example/cart.js";
import { allocator } from "../../src/renderer/example/diff-data.js";
import { cursorOn, cursorPlace, diffPages, dragOver, pixel, placeOf } from "./diff-page.js";

/** The cursor in a whole file: a definition's file in the peek, and a code block opened large (DX8). */
const open = diffPages(4193);
const shots = resolve(import.meta.dirname, "..", "..", "dist", "screenshots");

const FILE = "src/Orchard.Api/Storage/CoolRoomRegistry.cs";
const AT = 180;
/** Where the review's cursor is when the peek opens. */
const FROM = "Ln 37, Col 37";
/** 400 lines, which are drawn a hundred at a time, with the declaration on line 180. */
const REGISTRY = Array.from({ length: 400 }, (_, i) => {
  if (i + 1 === AT) return "    public Task<CoolRoom?> ColdestWithSpaceAsync(int crates)";
  if (i + 1 === AT + 1) return "    {";
  if (i + 1 === AT + 2) return "";
  return i === 399 ? "}" : `        shelf[${i + 1}] = crates;`;
});
const BLOCK = ["function warmest(rooms: Room[]) {", "  return rooms.at(-1);", "}"];

const data: BridgeData = {
  ...allocator,
  sessions: [
    { id: "1", title: "Cool room registry", cwd: "/Users/me/work/orchard", state: "running", startedAt: Date.now() },
  ],
  said: {
    "1": [
      yoursHello({
        id: "u9",
        role: "user",
        parts: [{ type: "text", content: `\`\`\`ts\n${BLOCK.join("\n")}\n\`\`\`` }],
      }),
    ],
  },
  definitions: {
    ColdestWithSpaceAsync: { state: "found", files: [{ path: FILE, lines: REGISTRY, at: [AT] }], more: false },
  },
};

/** A place at the end of a line, clear of its code. */
async function lineOf(field: Locator, no: number): Promise<At> {
  const box = await field.locator(`[data-no="${no}"]`).boundingBox();
  if (!box) throw new Error(`Line ${no} isn't shown`);
  return { x: box.x + box.width - 20, y: box.y + box.height / 2 };
}

const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());
/** The code without its line breaks: lines still far away are one text that holds them, and lose them once drawn. */
const codeIn = (page: Page, field: string) =>
  page.locator(field).evaluate((el) => (el.textContent ?? "").replaceAll("\n", ""));

/** The DX-selection and DX-cursor boards' own pixels: code selected on a plain line, and the cursor's line. */
const GROUNDS = {
  mocha: { selected: "#584c72", cursor: "#292a3b" },
  latte: { selected: "#cbb2f3", cursor: "#e3e6ea" },
};

type At = { x: number; y: number };

/** Pictures of the window in both themes, to look at, with the boards' grounds where code is selected and at the cursor. */
async function shoot(page: Page, name: string, selected: At, cursor: At) {
  mkdirSync(shots, { recursive: true });
  for (const mode of ["mocha", "latte"] as const) {
    await page.emulateMedia({ colorScheme: mode === "mocha" ? "dark" : "light" });
    await page.screenshot({ path: resolve(shots, `${name}-${mode}.png`), caret: "initial" });
    expect({ selected: await pixel(page, selected), cursor: await pixel(page, cursor) }).toEqual(GROUNDS[mode]);
  }
  await page.emulateMedia({ colorScheme: "dark" });
}

/** Tries every way to write in the field that has the cursor, and ends with an input method. */
async function writesNothing(page: Page, field: string) {
  const before = await codeIn(page, field);
  const cdp = await page.context().newCDPSession(page);
  for (const key of ["q", "Backspace", "Delete", "Control+x", "Control+v"]) await page.keyboard.press(key);
  await cdp.send("Input.insertText", { text: "typed" });
  expect(await codeIn(page, field)).toBe(before);
  await cdp.send("Input.imeSetComposition", { text: "ka", selectionStart: 2, selectionEnd: 2 });
  expect(await codeIn(page, field)).not.toBe(before);
  await cdp.send("Input.insertText", { text: "か" });
  await expect.poll(() => codeIn(page, field)).toBe(before);
}

/** Opens the declaration's whole file from line 37 of the review, whose cursor is before `ColdestWithSpaceAsync`. */
async function wholeFile() {
  const { page, article } = await open("mocha", "windows", data);
  await cursorOn(article, 37);
  const name = await placeOf(article.locator('.kd-review-row[data-side="new"][data-at="37"]'), "ColdestWithSpaceAsync");
  await page.mouse.click(name.left + 1, name.y);
  await expect.poll(() => cursorPlace(page)).toBe(FROM);
  await page.keyboard.press("g");
  await page.keyboard.press("d");
  const peek = page.locator(".kd-peek");
  await peek.getByText(`${FILE}:${AT}`).waitFor();
  await page.keyboard.press("Enter");
  await expect.poll(() => cursorPlace(page)).toBe(`Ln ${AT}, Col 5`);
  return { page, article, peek };
}

describe("the cursor in a definition's whole file", () => {
  it("starts on the declaration, moves and selects with the platform's keys, and copies the code alone", async () => {
    const { page, peek } = await wholeFile();
    const goes = async (chord: string, place: string) => {
      await page.keyboard.press(chord);
      await expect.poll(() => cursorPlace(page), { message: chord }).toBe(place);
    };
    await goes("ArrowDown", `Ln ${AT + 1}, Col 5`);
    await goes("ArrowDown", `Ln ${AT + 2}, Col 1`);
    await goes("ArrowUp", `Ln ${AT + 1}, Col 5`);
    await goes("End", `Ln ${AT + 1}, Col 6`);
    await goes("Home", `Ln ${AT + 1}, Col 1`);
    expect(await peek.locator("[data-cursor]").getAttribute("data-no")).toBe(String(AT + 1));
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    await page.keyboard.press("Shift+ArrowDown");
    await expect.poll(() => cursorPlace(page)).toContain(`Ln ${AT + 3}, Col 1 · `);
    const [brace, last] = [await placeOf(peek.locator(`[data-no="${AT + 1}"]`), "{"), await lineOf(peek, AT + 3)];
    await shoot(page, "peek-whole-selection", { x: brace.left - 5, y: brace.top + 1 }, last);
    await page.keyboard.press("Control+c");
    expect(await clipboard(page)).toBe(`${REGISTRY.slice(AT - 1, AT + 2).join("\n")}\n`);
    // Lines that weren't drawn yet are drawn anew as the cursor gets there, and it stays.
    await goes("Control+End", "Ln 400, Col 2");
    await peek.locator('[data-no="400"] .kd-code').waitFor();
    expect(await cursorPlace(page)).toBe("Ln 400, Col 2");
    await goes("Shift+ArrowUp", "Ln 399, Col 2 · 29 selected");
    await goes("Control+Home", "Ln 1, Col 1");
    await peek.locator('[data-no="1"] .kd-code').first().waitFor();
    expect(await cursorPlace(page)).toBe("Ln 1, Col 1");
    // All of it stays selected while the lines come to be drawn.
    await page.keyboard.press("Control+a");
    await expect.poll(() => cursorPlace(page)).toMatch(/^Ln 400, Col 2 · /);
    await peek.locator(".kd-peek-code").evaluate((el) => el.scrollTo(0, el.scrollHeight / 2));
    await peek.locator('[data-no="250"]').waitFor();
    // The rest of the lines near it are drawn and coloured in this time.
    await page.waitForTimeout(200);
    await page.keyboard.press("Control+c");
    expect(await clipboard(page)).toBe(REGISTRY.join("\n"));
    await page.close();
  });

  it("lets nothing write in it, and none of the review's keys act from it", async () => {
    const { page, article } = await wholeFile();
    await writesNothing(page, ".kd-peek-code");
    await expect.poll(() => cursorPlace(page)).toBe(`Ln ${AT}, Col 5`);
    for (const key of ["c", "v", "n"]) await page.keyboard.press(key);
    expect(await article.getByRole("textbox", { name: /^Comment on/ }).count()).toBe(0);
    expect(await cursorPlace(page)).toBe(`Ln ${AT}, Col 5`);
    await page.close();
  });

  it("keeps what was just selected when other lines are drawn before the browser says so", async () => {
    const { page } = await wholeFile();
    await page.evaluate(() => {
      window.getSelection()?.modify("extend", "forward", "lineboundary");
      // Stands in for a block that comes near: the peek hears of the change before it hears of the selection.
      document.querySelector(".kd-peek-block")?.append(document.createComment(""));
    });
    await expect.poll(() => cursorPlace(page)).toContain("selected");
    await page.close();
  });

  it("lets a selection go with Esc, then closes, and the review's cursor is where it was", async () => {
    const { page, peek } = await wholeFile();
    await page.keyboard.press("Shift+End");
    await expect.poll(() => cursorPlace(page)).toContain("selected");
    expect(await page.locator(".kd-mode").textContent()).toBe("VISUAL");
    await page.keyboard.press("Escape");
    await expect.poll(() => cursorPlace(page)).toBe(`Ln ${AT}, Col ${(REGISTRY[AT - 1] ?? "").length + 1}`);
    await page.keyboard.press("Escape");
    await peek.waitFor({ state: "detached" });
    await expect.poll(() => cursorPlace(page)).toBe(FROM);
    await page.close();
  });
});

describe("the cursor in a code block opened large", () => {
  it("moves, selects and copies, takes nothing written, and Esc lets go before it closes", async () => {
    const { page } = await open("mocha", "mac", data);
    await page.keyboard.press("Meta+1");
    await page.locator(".kd-code-block", { hasText: "warmest" }).getByRole("button", { name: /^Open/ }).click();
    const dialog = page.getByRole("dialog", { name: "File preview" });
    const field = dialog.getByRole("textbox", { name: "Lines of the file" });
    await field.locator(".kd-code").first().waitFor();
    const second = await placeOf(field.locator('[data-no="2"]'), "rooms");
    await page.mouse.click(second.left + 1, second.y);
    const line = () => field.locator("[data-cursor]").getAttribute("data-no");
    await expect.poll(line).toBe("2");
    // As in diff-cursor.visual.test.ts, the test names the editing command macOS binds to each chord.
    const cdp = await page.context().newCDPSession(page);
    const mac = async (key: string, command: string) => {
      const event = { key, code: key, modifiers: 4 };
      await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...event, commands: [command] });
      await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...event });
    };
    await mac("ArrowUp", "moveToBeginningOfDocument");
    await expect.poll(line).toBe("1");
    await mac("ArrowDown", "moveToEndOfDocument");
    await expect.poll(line).toBe("3");
    await writesNothing(page, ".kd-preview-src");
    await expect.poll(line).toBe("3");
    const first = await placeOf(field.locator('[data-no="1"]'), "warmest");
    await dragOver(page, { x: first.left, y: first.y }, { x: second.right, y: second.y });
    const colon = await placeOf(field.locator('[data-no="1"]'), ":");
    await shoot(page, "code-preview-selection", { x: colon.right + 1, y: colon.top + 1 }, await lineOf(field, 2));
    await page.keyboard.press("Control+c");
    expect(await clipboard(page)).toBe("warmest(rooms: Room[]) {\n  return rooms");
    await page.keyboard.press("Escape");
    expect(await page.evaluate(() => getSelection()?.isCollapsed)).toBe(true);
    expect(await dialog.isVisible()).toBe(true);
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "hidden" });
    await page.close();
  });
});
