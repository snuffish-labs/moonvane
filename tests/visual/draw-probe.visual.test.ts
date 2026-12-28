import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { expect, it } from "vitest";
import { drawDirections } from "./draw-directions.js";

// Temporary, for #2298: repeats the drawing on CI's own Chrome and prints the pictures of a round that differs.
it("shows what differs between today and C", { timeout: 300_000 }, async () => {
  const file = join(mkdtempSync(join(tmpdir(), "probe-")), "d.mjs");
  writeFileSync(
    file,
    `const d = (draw, recommended) => ({ name: "n", good: "g", cost: "c", recommended, draw });
export default { question: "Where?", directions: [
d(() => { const [one, two] = document.querySelectorAll("p"); one.firstChild.data = "Changed"; two.removeAttribute("hidden"); one.className = "a"; two.after(one); }, true),
d(() => { document.querySelector("main").innerHTML = "<h1>New</h1>"; document.head.append(document.createElement("style")); }),
d(() => {})] };`,
  );
  const end = Date.now() + 240_000;
  const seen: string[] = [];
  let rounds = 0;
  while (Date.now() < end) {
    const browser = await chromium.launch(
      process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
    );
    for (const nth of [1, 2]) {
      const page = await browser.newPage();
      await page.setContent('<main class="view"><p>One</p><p hidden="">Two</p><button>Send</button></main>');
      const out = mkdtempSync(join(tmpdir(), "probe-"));
      await drawDirections(page, file, out);
      const shot = (name: string) => readFileSync(join(out, `${name}.png`));
      rounds++;
      if (!shot("C").equals(shot("today"))) {
        seen.push(`round ${rounds}, page ${nth}`);
        if (seen.length < 4)
          for (const name of ["today", "B", "C"]) {
            console.error(`PROBE ${seen.length} ${name} ${shot(name).toString("base64")}`);
          }
      }
      await page.close();
    }
    await browser.close();
  }
  console.error(`PROBE rounds ${rounds} differed ${seen.length}: ${seen.join("; ")}`);
  expect(seen).toEqual(["never"]);
});
