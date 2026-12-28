import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Browser, chromium } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { drawDirections } from "./draw-directions.js";

/** What `npm run draw` does to the view a compare test has open. */
let browser: Browser;
beforeAll(async () => {
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
});
afterAll(() => browser?.close());

const VIEW = '<main class="view"><p>One</p><p hidden="">Two</p><button>Send</button></main>';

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
    "",
  );
  await drawDirections(page, file, out);
  const shot = (name: string) => readFileSync(join(out, `${name}.png`));
  expect(shot("A").equals(shot("today"))).toBe(false);
  expect(shot("B").equals(shot("today"))).toBe(false);
  // The third changes nothing, so it shows whatever the first two left behind.
  expect(shot("C").equals(shot("today"))).toBe(true);
  expect(await page.locator("body").innerHTML()).toBe(VIEW);
  expect(await page.locator("head style").count()).toBe(0);
  expect(shot("sheet").length).toBeGreaterThan(0);
  await page.close();
});

it("asks for three directions", async () => {
  const page = await browser.newPage();
  const { file, out } = directionsFile("", "");
  await expect(drawDirections(page, file, out)).rejects.toThrow("needs three directions");
  await page.close();
});
