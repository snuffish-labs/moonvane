import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium } from "playwright-core";
import { afterAll, beforeAll, describe, it } from "vitest";
import { watchForSilence } from "./why-silent.js";

/** What a demonstration that gives no answer is said to have been doing: only a run that fails asks it. */
const shots = resolve(import.meta.dirname, "..", "..", "dist", "screenshots");
let browser: Browser;

beforeAll(async () => {
  mkdirSync(shots, { recursive: true });
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
});

afterAll(() => browser?.close());

/** What is said of an example that runs `script` when it is asked for a step. */
async function saidOf(name: string, script: string): Promise<string> {
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(err.message));
  const html = { contentType: "text/html" };
  await page.route("http://tour.test/", (route) =>
    route.fulfill({ ...html, body: `<iframe src="http://example.test/${name}.html"></iframe>` }),
  );
  await page.route(`http://example.test/${name}.html`, (route) =>
    route.fulfill({ ...html, body: `<script>${script}</script>` }),
  );
  await page.goto("http://tour.test/");
  const whySilent = await watchForSilence(page, errors);
  await page.evaluate("frames[0].postMessage('show', '*')");
  return await whySilent(resolve(shots, `why-silent-${name}.png`));
}

describe("an example that gives no answer", () => {
  it.concurrent("is locked, and where, when its script never ends", async ({ expect }) => {
    const said = await saidOf("locked", "function neverEnds() { for (;;); } onmessage = () => neverEnds();");
    expect(said).toContain("Its page is locked");
    expect(said).toMatch(/Its script was at:\n {2}neverEnds locked\.html:1:\d+\n {2}onmessage locked\.html:1:\d+\n/);
    expect(said).toContain("Errors on the page: none");
  });

  it.concurrent("still replies, with its error and picture, when its script stopped", async ({ expect }) => {
    const said = await saidOf("stopped", "onmessage = () => { throw new Error('lost its place'); };");
    expect(said.split("\n")).toEqual([
      `Its picture is ${resolve(shots, "why-silent-stopped.png")}.`,
      "Its page still replies.",
      "Its script did nothing for 5 s.",
      "Errors on the page: lost its place",
    ]);
  });
});
