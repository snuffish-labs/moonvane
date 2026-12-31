import type { Browser } from "playwright-core";
import { afterAll, beforeAll, expect, it } from "vitest";
import { launch } from "./pages.js";

/** A page that says what it finds as it opens, on an address of its own. */
const HTML = `<script>
  seen = { script: window.given, stored: localStorage.length, width: innerWidth, dark: matchMedia("(prefers-color-scheme: dark)").matches };
</script><body style="margin:0"><p style="margin:0">Text</p>`;
const ADDRESS = "http://page.test/";
let browser: Browser;

beforeAll(async () => {
  browser = await launch();
}, 60_000);
afterAll(() => browser?.close());

/** Opens the page with `options`, and what it found. */
async function open(options: Parameters<Browser["newPage"]>[0], given?: string) {
  const page = await browser.newPage(options);
  await page.route(ADDRESS, (route) => route.fulfill({ contentType: "text/html", body: HTML }));
  if (given) await page.addInitScript(`window.given = ${JSON.stringify(given)}`);
  await page.goto(ADDRESS);
  return { page, seen: await page.evaluate("seen") };
}

it("gives a closed page to the next test with nothing of the last one in it", async () => {
  const errors: string[] = [];
  const first = await open({ colorScheme: "dark", viewport: { width: 900, height: 600 } }, "the first");
  first.page.on("pageerror", (e) => errors.push(e.message));
  await first.page.evaluate(
    "localStorage.setItem('kept', 'yes'), addEventListener('pagehide', () => (localStorage.late = 1))",
  );
  await first.page.mouse.move(5, 5);
  expect(first.seen).toEqual({ script: "the first", stored: 0, width: 900, dark: true });
  await first.page.close();

  const second = await open({});
  expect(second.page).toBe(first.page);
  expect(second.seen).toEqual({ stored: 0, width: 1280, dark: false });
  expect(await second.page.evaluate("document.querySelector('p').matches(':hover')")).toBe(false);
  await second.page.evaluate("setTimeout(() => { throw new Error('of the second') })");
  await second.page.waitForEvent("pageerror");
  expect(errors).toEqual([]);
  await second.page.close();
});

it("gives two tests at once a page each, and one of another computer a new one", async () => {
  const [a, b] = await Promise.all([browser.newPage(), browser.newPage()]);
  expect(a).not.toBe(b);
  await Promise.all([a.close(), b.close()]);
  const mac = await browser.newPage({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" });
  expect([a, b]).not.toContain(mac);
  await mac.close();
});

it("doesn't keep a page whose clock a test has set", async () => {
  const { page } = await open({});
  await page.clock.install({ time: 0 });
  await page.close();
  expect(page.isClosed()).toBe(true);
  expect(await browser.newPage()).not.toBe(page);
});
