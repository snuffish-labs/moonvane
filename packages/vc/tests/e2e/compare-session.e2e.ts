import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { afterAll, expect, it } from "vitest";
import { browser, canRun, closeBrowser, frame, openApp, ROOT } from "./harness.js";

afterAll(closeBrowser);

/**
 * `npm run compare` for the session view (board C-session): the root's compare test stubs the bridge, so it can't
 * show a session; this one runs vc's real server. It shoots the board's example at 1440×900 in Mocha and Latte and
 * writes it beside the board's render to the root's dist/screenshots/compare.
 */
const repo = join(ROOT, "..", "..");
const boards = join(repo, "docs", "design", "boards");
const out = join(repo, "dist", "screenshots", "compare");

const HEADERS = `<div class="recommend"><b>My recommendation: B.</b> The split header keeps Save in reach on long forms.</div>
<h2 data-editable>Three header styles</h2><div class="options">
  <div class="option" data-choice="a"><div class="letter">A</div><div class="content"><h3>Plain title</h3><p>Title and breadcrumb; actions at the bottom.</p></div></div>
  <div class="option" data-choice="b"><div class="letter">B</div><div class="content"><h3>Split header <span class="recommended">Recommended</span></h3><p>Save and Cancel on the right, sticky.</p></div></div>
  <div class="option" data-choice="c"><div class="letter">C</div><div class="content"><h3>Tabbed header</h3><p>Profile, Security, Billing tabs.</p></div></div>
</div>`;

/** An earlier screen of the board's three, answered with `pick`. */
const EARLIER = (title: string) => `<h2>${title}</h2><div class="options">
  <div class="option" data-choice="a"><div class="letter">A</div><div class="content"><h3>First</h3></div></div>
  <div class="option" data-choice="b"><div class="letter">B</div><div class="content"><h3>Second</h3></div></div>
</div>`;

/** The board's render and the build's shot side by side, labelled, drawn by the browser so it needs no image tool. */
async function sideBySide(page: Page, title: string, board: Buffer, build: Buffer, path: string) {
  const img = (png: Buffer) => `data:image/png;base64,${png.toString("base64")}`;
  await page.setViewportSize({ width: 2 * 1440 + 24, height: 900 + 56 });
  await page.setContent(`<body style="margin:0;background:#333;color:#fff;font:600 24px system-ui">
    <div style="display:flex;gap:24px">
      <figure style="margin:0"><figcaption style="padding:12px">MOCKUP · ${title}</figcaption>
        <img src="${img(board)}" width="1440" height="900"></figure>
      <figure style="margin:0"><figcaption style="padding:12px">BUILD · ${title}</figcaption>
        <img src="${img(build)}" width="1440" height="900"></figure>
    </div></body>`);
  await page.screenshot({ path });
}

it.skipIf(!canRun)("writes C-session beside its board in Mocha and Latte", async () => {
  const app = await openApp();
  const { page, hub } = app;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  hub.reset({ cwd: "/Users/me/work/shop-web", forkOf: null, sessionId: null }, [
    { id: "u1", role: "user", parts: [{ type: "text", content: "Show me three header styles for the account page." }] },
    {
      id: "m1",
      role: "assistant",
      parts: [
        {
          type: "text",
          content: "The page renders Toolbar and three sections. The split header keeps Save in reach on long forms.",
        },
      ],
    },
  ] as never);
  hub.setAuth("subscription");
  // The board's strip: two screens answered (✓ B, ✓ A), then the one waiting.
  for (const [file, pick] of [
    ["header-styles.html", "Second"],
    ["nav-layout.html", "First"],
  ] as const) {
    const answered = hub.screens.show(file, EARLIER(file));
    await frame(page).getByText(pick).click();
    await page.getByRole("button", { name: "Send to Claude" }).click();
    await answered;
  }
  hub.contracts.save({
    screen: "headers.html",
    version: 1,
    state: "agreed",
    reminded: false,
    file: "contract-headers-1.html",
    rows: [],
    updatedAt: Date.now(),
  });
  void hub.screens.show("headers.html", HEADERS);
  await frame(page).getByText("Tabbed header").waitFor();
  // The board shows B picked, the recommendation, so the inspector names it.
  await frame(page).locator('[data-choice="b"] h3').click();
  await expect.poll(() => page.locator(".insp-rows").innerText()).toContain("Follows the recommendation");
  mkdirSync(out, { recursive: true });
  for (const [mode, colorScheme] of [
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await page.evaluate("document.fonts.ready");
    // The screen's colours ease over 0.15 s when the theme flips (frame.css), and the frame doesn't follow reduced motion.
    await page.waitForTimeout(400);
    const build = await page.screenshot();
    const shots = await (await browser()).newPage();
    const board = readFileSync(join(boards, `C-session-${mode}.png`));
    await sideBySide(shots, `C-session · ${mode}`, board, build, join(out, `C-session-${mode}.png`));
    await shots.close();
  }
  await app.close();
  expect(errors).toEqual([]);
});
