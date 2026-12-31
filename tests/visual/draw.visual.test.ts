import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser, Page } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { drawDirections } from "./draw-directions.js";
import { launch } from "./pages.js";

/** What `npm run draw` does to the view a compare test has open. */
let browser: Browser;
beforeAll(async () => {
  browser = await launch();
});
afterAll(() => browser?.close());

const VIEW = '<main class="view"><p>One</p><p hidden="">Two</p><button>Send</button></main>';
const FIELDS = `<input value="a"><input type="checkbox"><div id="list" style="height: 40px; overflow: auto">
  <p>One</p><p>Two</p><p>Three</p></div>`;

/**
 * What the third direction finds is told by the page, not by its picture: Chrome paints only what changed, and can leave
 * a pixel's worth of a letter's edge different after that (#2298).
 */
const found = (page: Page) => page.evaluate(() => (window as unknown as { found: unknown }).found);

/** Writes the file a session gives `npm run draw`, with these three `draw` bodies. */
function directionsFile(...draws: string[]): { file: string; out: string } {
  const out = mkdtempSync(join(tmpdir(), "draw-"));
  const directions = draws.map(
    (draw, i) => `{ name: "D${i}", good: "g", cost: "c", recommended: ${i === 0}, draw() { ${draw} } }`,
  );
  const file = join(out, "directions.mjs");
  writeFileSync(file, `export default { question: "Where?", directions: [${directions.join(",")}] };`);
  return { file, out };
}

it("draws each direction on the view as it is today, and leaves the view as it was", async () => {
  const page = await browser.newPage();
  await page.setContent(VIEW);
  const { file, out } = directionsFile(
    `const [one, two] = document.querySelectorAll("p");
     one.firstChild.data = "Changed"; two.removeAttribute("hidden"); one.className = "a"; two.after(one);`,
    `document.querySelector("main").innerHTML = "<h1>New</h1>"; document.head.append(document.createElement("style"));`,
    "window.found = [document.body.innerHTML, document.head.childElementCount];",
  );
  await drawDirections(page, file, out);
  const shot = (name: string) => readFileSync(join(out, `${name}.png`));
  expect(shot("A").equals(shot("today"))).toBe(false);
  expect(shot("B").equals(shot("today"))).toBe(false);
  expect(await found(page)).toEqual([VIEW, 0]);
  expect(await page.locator("body").innerHTML()).toBe(VIEW);
  expect(await page.locator("head style").count()).toBe(0);
  expect(shot("sheet").length).toBeGreaterThan(0);
  await page.close();
});

it("takes back what was typed, ticked and scrolled, and the scroll of a part that was removed", async () => {
  const page = await browser.newPage();
  await page.setContent(FIELDS);
  await page.locator("#list").evaluate((list) => list.scrollTo(0, 30));
  const { file, out } = directionsFile(
    `const [text, box] = document.querySelectorAll("input");
     text.value = "typed"; box.checked = true; document.querySelector("#list").scrollTop = 0;`,
    `document.querySelector("#list").remove();`,
    `const [text, box] = document.querySelectorAll("input");
     window.found = [text.value, box.checked, document.querySelector("#list").scrollTop];`,
  );
  await drawDirections(page, file, out);
  expect(await found(page)).toEqual(["a", false, 30]);
  await page.close();
});

it("calls a mix of earlier directions by the letters after theirs", async () => {
  const page = await browser.newPage();
  await page.setContent(VIEW);
  const { file, out } = directionsFile("", "", "");
  writeFileSync(file, readFileSync(file, "utf8").replace("{ question", '{ letters: "DEF", question'));
  await drawDirections(page, file, out);
  expect(readdirSync(out).filter((name) => /^[A-Z]\.png$/.test(name))).toEqual(["D.png", "E.png", "F.png"]);
  await page.close();
});

it("asks for three directions", async () => {
  const page = await browser.newPage();
  const { file, out } = directionsFile("", "");
  await expect(drawDirections(page, file, out)).rejects.toThrow("needs three directions");
  await page.close();
});
