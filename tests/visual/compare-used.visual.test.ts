import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";
import { installBridge } from "../../src/renderer/example/bridge.js";
import { pull } from "../../src/renderer/example/pull-review-data.js";
import { overdueFiles } from "./overdue-files.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** *Used in this PR*'s part of `npm run compare`: the context rail of a file with 20 uses beside UP-names, with its first name open beside UP-open, and of one with a single use beside UP-one. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4474, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  mkdirSync(resolve(out, "build"), { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

const paths = overdueFiles.map((f) => f.path);
const overdue = pull({
  ...{ id: 1482, title: "Remind people about overdue books", group: "waiting" },
  firstRead: {
    state: "read",
    read: {
      ...{ summary: "Finds loans that are late and sends a reminder.", comments: [], signals: null, walk: null },
      order: paths.map((path) => ({
        path,
        why: path.endsWith("OverdueLoan.cs")
          ? "The new types that the finder, the job and the e-mail share. Start here."
          : "The days the library is open.",
      })),
      chapters: [
        {
          ...{ title: "Overdue loans", story: "Finds what is late, and why.", note: "", minutes: 6 },
          paths: paths.slice(0, 3),
        },
        { ...{ title: "Reminders", story: "Sends the reminders.", note: "", minutes: 8 }, paths: paths.slice(3) },
      ],
    },
  },
});

/** The review's Files with `path` in view. */
async function openFile(mode: "mocha" | "latte", path: string): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: mode === "mocha" ? "dark" : "light",
    reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  page.setDefaultTimeout(5000);
  await page.addInitScript(installBridge, {
    ...{ past: [], sessions: [], waiting: [], diffs: [], threads: [], pullDiffs: overdueFiles },
    inbox: { state: "synced" as const, at: new Date().toISOString(), pulls: [overdue], failures: [], error: null },
  });
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+Shift+p");
  await page.getByRole("button", { name: "Start review" }).click();
  await page.getByRole("tab", { name: /^Files/ }).click();
  await page.locator(".kd-review-row .kd-code").first().waitFor();
  await page.getByRole("article", { name: path }).focus();
  await page
    .locator(".kd-pull-rail-file")
    .getByText(path.slice(path.lastIndexOf("/") + 1))
    .waitFor();
  return page;
}

const VIEWS = [
  ["UP-names", "src/Loans/OverdueLoan.cs", null],
  ["UP-open", "src/Loans/OverdueLoan.cs", "OverdueLoan"],
  ["UP-one", "src/Loans/LibraryCalendar.cs", null],
] as const;

for (const mode of ["mocha", "latte"] as const) {
  for (const [name, path, opened] of VIEWS) {
    it(`shows ${name} as its board, ${mode}`, async () => {
      const page = await openFile(mode, path);
      const used = page.getByRole("region", { name: "Used in this PR" });
      if (opened) await used.getByRole("button", { name: opened, exact: true }).click();
      // Nothing is cut or pushed out of the rail's normal width but the ends of its lines of code.
      const over = await used.evaluate((section) =>
        [...section.querySelectorAll("p, li, ul")]
          .filter((e) => e.scrollWidth > e.clientWidth + 1)
          .map((e) => e.className),
      );
      expect(over).toEqual([]);
      const build = await page.screenshot({ path: resolve(out, "build", `${name}-${mode}.png`) });
      const board = readFileSync(resolve(boards, `${name}-${mode}.png`));
      await sideBySide(page, `${name}, ${mode}`, board, build, resolve(out, `${name}-${mode}.png`));
      await page.close();
    }, 30_000);
  }
}
