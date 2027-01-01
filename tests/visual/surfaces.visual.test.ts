import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Locator, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { keepOnly } from "./gallery-parts.js";
import { launch } from "./pages.js";

/**
 * Interactive visual and axe-core regression suite over the v1.1 DSL surface fixtures in the built component gallery
 * (`npm run gallery`), in both Mocha and Latte.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let page: Page;

async function expectNoSeriousAxe(selector: string): Promise<void> {
  const results = (await page.evaluate(
    `(async () => axe.run(document.querySelector(${JSON.stringify(selector)})))()`,
  )) as axe.AxeResults;
  const issues = results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .flatMap((v) => v.nodes.map((n) => `${v.id} (${v.impact}): ${n.target.join(" ")} ${n.failureSummary ?? ""}`));
  expect(issues).toEqual([]);
}

async function surfaceIn(mode: "mocha" | "latte", title: string): Promise<{ locator: Locator; selector: string }> {
  const selector = `[data-theme="${mode}"] section.kd-surf[aria-label="${title}"]`;
  await keepOnly(page, selector);
  return { locator: page.locator(selector), selector };
}

beforeAll(async () => {
  server = await preview({ configFile: resolve(root, "vite.config.ts"), preview: { port: 4174, strictPort: false } });
  const url = server.resolvedUrls?.local[0];
  if (!url) throw new Error("vite preview printed no local URL");
  browser = await launch();
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await page.goto(url);
  await page.evaluate("document.fonts.ready");
  await page.addScriptTag({ content: axe.source });
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

/** Whether `its` draws two frames within 3 s: Playwright waits for those before it clicks or takes a picture. */
const draws = async (its: Page | Promise<Page>) => {
  const late = new Promise((done) => setTimeout(() => done(false), 3_000));
  const frames = Promise.resolve(its).then((page) =>
    page.evaluate("new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))"),
  );
  return Promise.race([frames, late]);
};

// Once in CI the page stood still from one test on, and nothing said whether the browser did too (#2897).
afterEach(async ({ task }) => {
  if (task.result?.state !== "fail") return;
  const opened = browser.newPage();
  try {
    console.error(`draws frames: this page ${await draws(page)}, a new one ${await draws(opened)}`);
  } finally {
    void opened.then((p) => p.close()).catch(() => undefined);
  }
});

describe("v1.1 DSL surfaces (interactive visual and axe)", () => {
  it.each(["mocha", "latte"] as const)("draws links in a table, rows and buttons in %s", async (mode) => {
    const { locator: surf, selector } = await surfaceIn(mode, "Open pull requests");
    await surf.scrollIntoViewIfNeeded();
    expect(await surf.getByRole("link").count()).toBe(7);
    // A click on a badge in the row is the row's; one on a button in it is the button's.
    const under = (part: Locator) =>
      part.evaluate((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return document.elementFromPoint(x + width / 2, y + height / 2)?.closest("a, button")?.tagName;
      });
    const last = surf.locator(".kd-surf-row").last();
    await last.scrollIntoViewIfNeeded();
    expect(await under(last.locator(".kd-surf-row-beside .kd-surf-badge"))).toBe("A");
    expect(await under(surf.getByRole("button", { name: "Approve" }).first())).toBe("BUTTON");
    // A row's own fill while pointed at is where its title is hardest to read.
    await surf.locator("a.kd-surf-row-main").first().hover();
    await expectNoSeriousAxe(selector);
    await surf.screenshot({ path: resolve(shots, `surface-links-${mode}.png`) });
  });

  it.each(["mocha", "latte"] as const)(
    "draws icons at their size and keeps rows inside their list in %s",
    async (mode) => {
      const { locator: surf, selector } = await surfaceIn(mode, "Folder layout");
      await surf.scrollIntoViewIfNeeded();
      const widths = (icons: Locator) =>
        icons.evaluateAll((all) => all.map((icon) => icon.getBoundingClientRect().width));
      expect(await widths(surf.locator(".kd-surf-row svg"))).toEqual(Array(5).fill(16));
      expect(await widths(surf.locator(".kd-surf-btn-wrap svg"))).toEqual([14, 14]);
      const spill = await surf
        .locator(".kd-surf-row")
        .evaluateAll((rows) =>
          rows.map(
            (row) => row.getBoundingClientRect().right - (row.parentElement?.getBoundingClientRect().right ?? 0),
          ),
        );
      expect(Math.max(...spill)).toBeLessThanOrEqual(0);
      await expectNoSeriousAxe(selector);
      await surf.screenshot({ path: resolve(shots, `surface-layout-${mode}.png`) });
    },
  );

  it.each(["mocha", "latte"] as const)(
    "keeps questions readable and in their tile while answered in %s",
    async (mode) => {
      const { locator: surf, selector } = await surfaceIn(mode, "Folder layout");
      await surf.evaluate((el) => {
        el.style.width = "300px";
      });
      await surf.getByRole("button", { name: "3 questions for you" }).click();
      // The first question has an answer of Claude's own: past Do that is the button for another one.
      await page.keyboard.press("Tab");
      await page.keyboard.press("Enter");
      // Pasted, not typed: a key at a time took most of the time this test has on a slow machine.
      await page.keyboard.insertText(`Mirror them, ${"and-keep-the-names-".repeat(6)}`);
      await page.keyboard.press("Enter");
      await surf.getByRole("button", { name: "2 questions for you" }).click();
      await page.keyboard.press("Enter");
      await surf.getByRole("button", { name: /^Do that/ }).click();
      await surf.getByRole("button", { name: "1 question for you" }).waitFor();
      await expectNoSeriousAxe(selector);
      await surf.screenshot({ path: resolve(shots, `surface-questions-${mode}.png`) });
      const spill = await surf.evaluate((el) => {
        const parts = [...el.querySelectorAll(".kd-surf-question *")];
        return Math.max(...parts.map((p) => p.getBoundingClientRect().right)) - el.getBoundingClientRect().right;
      });
      expect(spill).toBeLessThanOrEqual(0);
      // Back to how the other tests find it.
      await surf.getByRole("textbox", { name: /^Your answer/ }).press("Escape");
      for (const left of ["2 questions for you", "3 questions for you"]) {
        await surf
          .getByRole("button", { name: /^Change your answer/ })
          .first()
          .click();
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.press("Backspace");
        await page.keyboard.press("Escape");
        await surf.getByRole("button", { name: left }).waitFor();
      }
      await surf.evaluate((el) => el.style.removeProperty("width"));
    },
    // Typing with every surface of the gallery on the page takes about as long as the default 5 s.
  );

  it("leaves a click on a disclosure in a row that opens a page to the disclosure", async () => {
    const { locator: surf } = await surfaceIn("mocha", "Open pull requests");
    const beside = surf.locator(".kd-surf-row[data-clicks] > .kd-surf-row-beside").first();
    await beside.scrollIntoViewIfNeeded();
    const hit = await beside.evaluate((el) => {
      const details = el.ownerDocument.createElement("details");
      const summary = el.ownerDocument.createElement("summary");
      summary.textContent = "Files";
      details.append(summary);
      el.append(details);
      const { left, top, width, height } = summary.getBoundingClientRect();
      const under = el.ownerDocument.elementFromPoint(left + width / 2, top + height / 2);
      details.remove();
      return under === summary;
    });
    expect(hit).toBe(true);
  });

  it.each(["mocha", "latte"] as const)("fades code that runs on, and wraps it, in %s", async (mode) => {
    const { locator: surf, selector } = await surfaceIn(mode, "Code");
    const block = surf.locator(".kd-surf-code").first();
    const pre = block.locator("pre");
    await surf.evaluate((el) => Object.assign(el.style, { width: "400px" }));
    const wrap = block.getByRole("button", { name: "Wrap" });
    await wrap.waitFor();
    expect(await pre.getAttribute("data-runs-on")).toBe("true");
    // ui-sdk's stylesheet, which the window loads too, draws every code as a chip.
    expect(await pre.locator("code").evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgba(0, 0, 0, 0)");
    await expectNoSeriousAxe(selector);
    await surf.screenshot({ path: resolve(shots, `surface-code-${mode}.png`) });

    // At the end of the longest line nothing fades, and Wrap is still there.
    await pre.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
    await surf.locator(".kd-surf-code").first().locator("pre:not([data-runs-on])").waitFor();
    await wrap.click();
    expect(await pre.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    await surf.evaluate((el) => el.removeAttribute("style"));
  });

  it.each(["mocha", "latte"] as const)(
    "fits a table's columns, and stacks and still sorts its rows when narrow, in %s",
    async (mode) => {
      const { locator: surf, selector } = await surfaceIn(mode, "Tables");
      const before = page.viewportSize();
      await page.setViewportSize({ width: 2400, height: 1000 });
      for (const layout of ["columns", "stacked"]) {
        // Over what is beside it, since the gallery's halves are narrower than a table with its columns.
        await surf.evaluate(
          (el, width) => {
            Object.assign(el.style, { width, position: "relative", zIndex: "1" });
          },
          layout === "stacked" ? "300px" : "1000px",
        );
        const row = surf.locator("tbody tr").first();
        expect(await row.evaluate((el) => getComputedStyle(el).display)).toBe(
          layout === "columns" ? "table-row" : "flex",
        );
        const past = await surf.evaluate((el) =>
          [...el.querySelectorAll(".kd-surf-table-wrap")].map((wrap) => wrap.scrollWidth - wrap.clientWidth),
        );
        expect(past, layout).toEqual([0, 0, 0]);
        await expectNoSeriousAxe(selector);
        await surf.screenshot({ path: resolve(shots, `surface-tables-${layout}-${mode}.png`) });
        const first = surf.locator("table").nth(1).locator("tbody tr").first();
        const files = surf.getByRole("button", { name: "Files" });
        await files.click();
        expect(await first.textContent()).toContain("Drop the old checkout");
        await files.click();
        expect(await first.textContent()).toContain("Move the cart to v2");
      }
      await surf.evaluate((el) => el.removeAttribute("style"));
      if (before) await page.setViewportSize(before);
    },
  );

  it.each(["mocha", "latte"] as const)(
    "starts a list's row titles in line, with an icon or without, and fits rows in a narrow surface in %s",
    async (mode) => {
      const { locator: list, selector } = await surfaceIn(mode, "Phase 2 progress");
      await list.scrollIntoViewIfNeeded();
      const starts = await list
        .locator(".kd-surf-row-title")
        .evaluateAll((titles) => titles.map((title) => title.getBoundingClientRect().left));
      expect(new Set(starts).size).toBe(1);
      await expectNoSeriousAxe(selector);
      await list.screenshot({ path: resolve(shots, `surface-rows-${mode}.png`) });
      for (const title of ["Phase 2 progress", "Open pull requests", "Folder layout"]) {
        const { locator: surf } = await surfaceIn(mode, title);
        const spill = await surf.evaluate((el) => {
          el.style.width = "300px";
          const right = Math.max(
            ...[...el.querySelectorAll(".kd-surf-row *")].map((part) => part.getBoundingClientRect().right),
          );
          const edge = el.getBoundingClientRect().right;
          return right - edge;
        });
        await surf.screenshot({ path: resolve(shots, `surface-narrow-${title.split(" ")[0]}-${mode}.png`) });
        await surf.evaluate((el) => el.style.removeProperty("width"));
        expect(spill).toBeLessThanOrEqual(0);
      }
    },
  );

  it.each(["mocha", "latte"] as const)("fits each diagram label inside its node in %s", async (mode) => {
    const { locator: surf, selector } = await surfaceIn(mode, "Release flow");
    await surf.scrollIntoViewIfNeeded();
    const spill = await surf
      .locator(".kd-surf-flow-node")
      .evaluateAll((nodes: HTMLElement[]) =>
        nodes.filter((n) => n.scrollWidth > n.clientWidth || n.scrollHeight > n.clientHeight).map((n) => n.textContent),
      );
    expect(spill).toEqual([]);
    await expectNoSeriousAxe(selector);
    await surf.screenshot({ path: resolve(shots, `surface-diagrams-${mode}.png`) });
  });

  it.each(["mocha", "latte"] as const)("draws a picked diagram box like a picked option in %s", async (mode) => {
    const { locator: surf, selector } = await surfaceIn(mode, "Pick a box");
    await surf.scrollIntoViewIfNeeded();
    const fill = (name: string) =>
      surf.getByRole("button", { name, exact: true }).evaluate((el) => getComputedStyle(el).backgroundColor);
    const queue = surf.getByRole("button", { name: "Merge queue", exact: true });
    expect(await fill("Merge queue")).not.toBe(await fill("Pull request"));
    await queue.click();
    expect(await queue.getAttribute("aria-pressed")).toBe("true");
    // A start is drawn on --pick-surface, the ground a picked box takes.
    expect(await fill("Merge queue")).toBe(await fill("Pull request"));
    expect(await surf.getByRole("alert").count()).toBe(0);
    await expectNoSeriousAxe(selector);
    await surf.screenshot({ path: resolve(shots, `surface-diagram-pick-${mode}.png`) });
    // A diamond's clip hides an outline and a shadow, so its focus ring and picked edge are layers of its own.
    const diamond = surf.getByRole("button", { name: "Checks pass?", exact: true });
    const inner = () => diamond.evaluate((el) => getComputedStyle(el, "::before").backgroundColor);
    const plain = await fill("Checks pass?");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    expect(await fill("Checks pass?")).not.toBe(plain);
    expect(await inner()).toBe(plain);
    // Enter, as Space is the window's leader key on a button.
    await page.keyboard.press("Enter");
    expect(await diamond.getAttribute("aria-pressed")).toBe("true");
    await diamond.blur();
    expect(await inner()).toBe(await fill("Pull request"));
    await surf.screenshot({ path: resolve(shots, `surface-diagram-pick-diamond-${mode}.png`) });
  });

  it.each(["mocha", "latte"] as const)("drops, moves and keeps numbered pins on a mockup in %s", async (mode) => {
    const { locator: surf, selector } = await surfaceIn(mode, "Sidebar Header");
    await surf.scrollIntoViewIfNeeded();
    const frame = surf.locator(".kd-surf-frame").last();
    const height = (await frame.boundingBox())?.height;
    await surf.getByRole("button", { name: /^Comment/ }).click();
    // Comment mode must not stretch the mockup, or a pin's place would be wrong once it ends.
    expect((await frame.boundingBox())?.height).toBe(height);
    const layer = frame.getByRole("button", { name: /^Drop a pin/ });
    const box = await layer.boundingBox();
    if (!box) throw new Error("No pin layer");
    // Over the mockup's own controls the click still drops a pin; one at the corner stays whole inside the frame.
    await frame.click({ position: { x: box.width / 2, y: box.height / 2 } });
    await surf.getByLabel("Note for Pin 1").fill("Tighter here");
    await frame.click({ position: { x: box.width - 2, y: box.height - 2 } });
    await surf.getByLabel("Note for Pin 2").fill("Wrong corner");
    const [first, corner, around] = await Promise.all([
      frame.getByRole("button", { name: /^Pin 1/ }).boundingBox(),
      frame.getByRole("button", { name: /^Pin 2/ }).boundingBox(),
      frame.boundingBox(),
    ]);
    if (!first || !corner || !around) throw new Error("A pin isn't shown");
    expect(Math.abs(first.x + first.width / 2 - (box.x + box.width / 2))).toBeLessThan(2);
    expect(corner.x + corner.width).toBeLessThanOrEqual(around.x + around.width);
    expect(corner.y + corner.height).toBeLessThanOrEqual(around.y + around.height);
    await expectNoSeriousAxe(selector);
    await surf.screenshot({ path: resolve(shots, `surface-pins-${mode}.png`) });

    await page.keyboard.press("Enter");
    expect(await surf.getByLabel("Note for Pin 2").count()).toBe(0);
    for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
    expect((await frame.getByRole("button", { name: /^Pin 2/ }).boundingBox())?.x).toBeLessThan(corner.x);
    // A node's own comment button is still in reach.
    await frame
      .getByRole("button", { name: /^Comment on/ })
      .first()
      .click();
    expect(await surf.getByLabel(/^Comment note for/).isVisible()).toBe(true);
    await surf.getByRole("button", { name: "Comment (2)" }).click();
    expect(await layer.count()).toBe(0);
    expect(await frame.getByRole("button", { name: /^Pin/ }).count()).toBe(2);
    await surf.screenshot({ path: resolve(shots, `surface-pins-kept-${mode}.png`) });
  });

  it.each(["mocha", "latte"] as const)("reads out the chart row under the pointer in %s", async (mode) => {
    const { locator: surf, selector } = await surfaceIn(mode, "Build charts");
    const chart = surf.getByRole("figure", { name: "Builds a day" });
    await chart.scrollIntoViewIfNeeded();
    expect(await chart.locator("figcaption").textContent()).toContain("Fripassed 49");
    await chart.locator(".kd-surf-chart-band").nth(2).hover();
    expect(await chart.locator("figcaption").textContent()).toContain("Wedpassed 38");
    // A row of many bars fits the plot, and each bar still has a width.
    const dense = surf.getByRole("figure", { name: "Queue length" });
    const [plot, bar] = await Promise.all([
      dense.locator(".kd-surf-chart-plot").boundingBox(),
      dense.locator(".kd-surf-chart-bar").last().boundingBox(),
    ]);
    expect(bar?.width).toBeGreaterThan(0.5);
    expect((bar?.x ?? 0) + (bar?.width ?? 0)).toBeLessThanOrEqual((plot?.x ?? 0) + (plot?.width ?? 0) + 1);
    await chart.getByText("Show data").click();
    await expectNoSeriousAxe(selector);
    await surf.screenshot({ path: resolve(shots, `surface-charts-${mode}.png`) });
  });

  it.each(["mocha", "latte"] as const)(
    "sorts and filters table, toggles disclosure, and comments on Shiki code line ranges in %s",
    async (mode) => {
      const { locator: surf, selector } = await surfaceIn(mode, "Release health (v1.1)");
      await surf.scrollIntoViewIfNeeded();

      // Sparklines render as accessible SVGs.
      const sparks = surf.locator('svg[role="img"]');
      expect(await sparks.count()).toBe(2);

      // Sort table by duration ascending, then descending.
      const durationBtn = surf.getByRole("button", { name: "duration" });
      await durationBtn.click();
      expect(await durationBtn.locator("..").getAttribute("aria-sort")).toBe("ascending");
      expect(await surf.locator("tbody tr").first().textContent()).toContain("packages/dsl");

      await durationBtn.click();
      expect(await durationBtn.locator("..").getAttribute("aria-sort")).toBe("descending");
      expect(await surf.locator("tbody tr").first().textContent()).toContain("tests/visual");

      // Filter table via bound $ui.q input, check empty state, then reset.
      const filterInput = surf.getByLabel("Filter test suites");
      await filterInput.fill("core");
      expect(await surf.locator("tbody tr").count()).toBe(1);
      expect(await surf.locator("tbody tr").first().textContent()).toContain("packages/core");

      await filterInput.fill("nonexistent-suite");
      expect(await surf.getByText("No matching suites").isVisible()).toBe(true);
      await filterInput.fill("");
      expect(await surf.locator("tbody tr").count()).toBe(4);

      // Enter comment mode and Shift-click Shiki code lines 2..4 to open a line-range comment.
      await surf.getByRole("button", { name: /^Comment/ }).click();
      const snippet = surf.locator('[data-node-id="retry-snippet"]');
      await snippet.getByRole("button", { name: "Comment on line 2" }).click();
      await snippet.getByRole("button", { name: "Comment on line 4" }).click({ modifiers: ["Shift"] });

      const commentInput = surf.getByLabel("Comment note for retry-snippet:2-4");
      expect(await commentInput.isVisible()).toBe(true);
      await commentInput.fill("Use exponential backoff with jitter");
      await expectNoSeriousAxe(selector);
      await surf.screenshot({ path: resolve(shots, `surface-dashboard-${mode}.png`) });

      await surf.getByRole("button", { name: "Done" }).click();
      expect(await surf.getByRole("button", { name: "Comment (1)" }).isVisible()).toBe(true);

      // Exit comment mode and verify disclosure collapse/expand.
      await surf.getByRole("button", { name: "Comment (1)" }).click();
      const summary = surf.locator("summary", { hasText: "Shiki code & diff preview" });
      await summary.click();
      expect(await surf.locator("details.kd-surf-disclosure").getAttribute("open")).toBeNull();
      await summary.click();
      expect(await surf.locator("details.kd-surf-disclosure").getAttribute("open")).not.toBeNull();
    },
    30_000,
  );

  it.each(["mocha", "latte"] as const)(
    "switches Previous / Current / Diff revisions and supports double-click inline editing in %s",
    async (mode) => {
      const { locator: surf, selector } = await surfaceIn(mode, "Usage card revision");
      await surf.scrollIntoViewIfNeeded();

      // Switch to Diff mode and check diff banner + removed-node listing + axe contrast.
      await surf.getByRole("button", { name: "Diff" }).click();
      expect(await surf.getByText(/Removed:.*@legacy-beta/).isVisible()).toBe(true);
      // The sparkline's markup is the same in both revisions; only its bound $data.usage changed.
      expect(await surf.locator('[data-node-id="usage-spark"]').getAttribute("data-diff")).toBe("changed");
      await expectNoSeriousAxe(selector);
      await surf.screenshot({ path: resolve(shots, `surface-rev-diff-${mode}.png`) });

      // Switch to Previous and verify legacy Beta badge appears.
      await surf.getByRole("button", { name: "Previous" }).click();
      expect(await surf.getByText("Beta", { exact: true }).isVisible()).toBe(true);
      await expectNoSeriousAxe(selector);

      // Return to Current and double-click editable card title and button label.
      await surf.getByRole("button", { name: "Current" }).click();
      await surf.getByRole("button", { name: "Monthly usage" }).dblclick();
      const cardInput = surf.locator('input[aria-label="Edit usage-card"]');
      await cardInput.fill("Team usage");
      await cardInput.press("Enter");
      expect(await surf.getByText("Team usage").isVisible()).toBe(true);

      await surf.getByRole("button", { name: "Set spend cap" }).dblclick();
      const btnInput = surf.locator('input[aria-label="Edit usage-cta"]');
      await btnInput.fill("Save cap");
      await btnInput.press("Enter");
      expect(await surf.getByRole("button", { name: "Save cap" }).isVisible()).toBe(true);
      await expectNoSeriousAxe(selector);
    },
    30_000,
  );

  it.each(["mocha", "latte"] as const)(
    "expands an answered inline surface pill inside ChatLog with zero axe violations in %s",
    async (mode) => {
      const sessionSelector = `[data-theme="${mode}"] .kd-session-view`;
      await keepOnly(page, sessionSelector);
      const session = page.locator(sessionSelector);
      await session.scrollIntoViewIfNeeded();

      const pill = session.getByRole("button", { name: /Run database migration.*Action: allow/i });
      expect(await pill.getAttribute("aria-expanded")).toBe("false");
      await pill.click();
      expect(await pill.getAttribute("aria-expanded")).toBe("true");
      expect(await session.getByText("npm run db:migrate").isVisible()).toBe(true);

      // Pinned slot=pane dock renders alongside the primary stage decision and collapses cleanly.
      const dock = session.getByRole("region", { name: "Pinned surface" });
      expect(await dock.getByText("Pinned · Build Monitor").isVisible()).toBe(true);
      await dock.getByRole("button", { name: "Collapse" }).click();
      expect(await dock.getByRole("button", { name: "Expand" }).isVisible()).toBe(true);
      await dock.getByRole("button", { name: "Expand" }).click();

      await expectNoSeriousAxe(sessionSelector);
      await session.screenshot({ path: resolve(shots, `surface-session-inline-${mode}.png`) });
    },
    30_000,
  );

  it.each(["mocha", "latte"] as const)(
    "stacks the chat over the stage below the session view's 780px and puts them side by side above it in %s",
    async (mode) => {
      await keepOnly(page, `[data-theme="${mode}"] .kd-session-view`);
      const session = page.locator(`[data-theme="${mode}"] .kd-session-view`);
      const chat = session.locator(".kd-session-chat");
      const stage = session.locator(".kd-session-stage-pane");
      const before = await session.getAttribute("style");
      // Out of the gallery's half-page column, so the view is as wide as each case sets it.
      const sizeTo = (width: number) =>
        session.evaluate((el: HTMLElement, w) => {
          Object.assign(el.style, {
            position: "fixed",
            left: "0",
            top: "0",
            zIndex: "1",
            width: `${w}px`,
            height: "640px",
          });
        }, width);

      await sizeTo(700);
      const [chatNarrow, stageNarrow] = await Promise.all([chat.boundingBox(), stage.boundingBox()]);
      expect(chatNarrow?.width).toBe(700);
      expect(stageNarrow?.width).toBe(700);
      expect(stageNarrow?.y).toBe((chatNarrow?.y ?? 0) + (chatNarrow?.height ?? 0));
      expect(await session.locator(".kd-session-splitter").isVisible()).toBe(false);
      await session.screenshot({ path: resolve(shots, `session-700-${mode}.png`) });

      await sizeTo(1000);
      const [chatWide, stageWide] = await Promise.all([chat.boundingBox(), stage.boundingBox()]);
      expect(stageWide?.y).toBe(chatWide?.y);
      expect(stageWide?.x).toBeGreaterThan((chatWide?.x ?? 0) + (chatWide?.width ?? 0));
      expect(await session.locator(".kd-session-splitter").isVisible()).toBe(true);
      await session.screenshot({ path: resolve(shots, `session-1000-${mode}.png`) });

      await session.evaluate((el: HTMLElement, style) => el.setAttribute("style", style ?? ""), before);
    },
    30_000,
  );

  it("keeps the stage's content as wide with a scrollbar as without, so that a drawing can't jump between two", async () => {
    // A browser of its own: Playwright hides the scrollbars in the others, and this unpins what other tests need.
    const withBars = await chromium.launch({
      ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
      ignoreDefaultArgs: ["--hide-scrollbars"],
    });
    const fresh = await withBars.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await fresh.goto(page.url());
    await keepOnly(fresh, '[data-theme="mocha"] .kd-session-view');
    const session = fresh.locator('[data-theme="mocha"] .kd-session-view');
    const at = (height: string, scroller: string, content: string) =>
      session.evaluate(
        async (el: HTMLElement, [h, scroller, content]) => {
          Object.assign(el.style, {
            position: "fixed",
            inset: "0 auto auto 0",
            zIndex: "1",
            width: "1000px",
            height: h ?? "",
          });
          // The view places its sides once it has seen its new size.
          for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
          const pane = el.querySelector(scroller ?? "");
          const box = pane?.getBoundingClientRect();
          const inside = pane?.querySelector(content ?? "")?.getBoundingClientRect();
          if (!pane || !box || !inside) throw new Error("There is no stage");
          const room = [inside.left - box.left, box.right - inside.right].map(Math.round);
          return {
            scrolls: pane.scrollHeight > pane.clientHeight,
            width: pane.clientWidth,
            room,
          };
        },
        [height, scroller, content] as const,
      );
    const isSteady = async (scroller: string, content: string) => {
      const low = await at("200px", scroller, content);
      const high = await at("3000px", scroller, content);
      expect([low.scrolls, high.scrolls], scroller).toEqual([true, false]);
      expect(low.width, scroller).toBe(high.width);
      return high.room;
    };
    // Over a dock the primary surface scrolls by itself, and without one the whole stage.
    await isSteady(".kd-stage-primary", ".kd-surf");
    await session
      .getByRole("region", { name: "Pinned surface" })
      .getByRole("button", { name: "Unpin" })
      .dispatchEvent("click");
    const [left, right] = await isSteady(".kd-session-stage-pane", ".kd-stage");
    expect(left).toBe(right);
    await withBars.close();
  });

  it.each(["mocha", "latte"] as const)(
    "keeps the stage's last buttons off its foot, and its header's buttons named in %s",
    async (mode) => {
      await keepOnly(page, `[data-theme="${mode}"] .kd-session-view`);
      const session = page.locator(`[data-theme="${mode}"] .kd-session-view`);
      const stage = session.locator(".kd-session-stage-pane");
      const dock = session.getByRole("region", { name: "Pinned surface" });
      const before = await session.getAttribute("style");
      const roomUnderStage = () =>
        stage.evaluate((pane: HTMLElement) => {
          for (const part of [pane, pane.querySelector(".kd-stage-primary")]) part?.scrollTo(0, part.scrollHeight);
          const last = pane.querySelector(".kd-stage")?.getBoundingClientRect().bottom ?? Number.NaN;
          const spill = Math.max(...[...pane.querySelectorAll("button")].map((b) => b.getBoundingClientRect().bottom));
          return pane.getBoundingClientRect().bottom - Math.max(last, spill);
        });
      await dock.getByRole("button", { name: "Collapse" }).click();
      // Too low for the surface, so the stage scrolls.
      await session.evaluate((el: HTMLElement) => {
        Object.assign(el.style, { position: "fixed", inset: "0 auto auto 0", zIndex: "1", width: "1000px" });
        el.style.height = "320px";
      });
      expect(await roomUnderStage()).toBeGreaterThanOrEqual(12);
      await dock.getByRole("button", { name: "Unpin" }).click();
      expect(await roomUnderStage()).toBeGreaterThanOrEqual(12);

      const pin = stage.getByRole("button", { name: "Pin", exact: true });
      expect(await pin.innerText()).toBe("");
      await session.evaluate((el: HTMLElement) => {
        el.style.width = "1440px";
        el.style.setProperty("--kd-stage-width", "70%");
      });
      expect(await pin.innerText()).toBe("Pin");
      await session.evaluate((el: HTMLElement, style) => el.setAttribute("style", style ?? ""), before);
    },
    30_000,
  );

  it.each(["mocha", "latte"] as const)(
    "keeps the stage's header and an open note in view to the end of what scrolls in %s",
    async (mode) => {
      // Its own page: the pinned surface another test unpinned is back.
      const fresh = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
      await fresh.goto(page.url());
      await keepOnly(fresh, `[data-theme="${mode}"] .kd-session-view`);
      const session = fresh.locator(`[data-theme="${mode}"] .kd-session-view`);
      const stage = session.locator(".kd-session-stage-pane");
      const dock = session.getByRole("region", { name: "Pinned surface" });
      const tall = (height: number) =>
        session.evaluate((el: HTMLElement, h) => {
          Object.assign(el.style, { position: "fixed", inset: "0 auto auto 0", zIndex: "1", width: "1000px" });
          el.style.height = `${h}px`;
        }, height);
      const pin = stage.getByRole("button", { name: "Pin", exact: true });
      /** Scrolls the stage to its end, and says what a click on the middle of `part` would then hit. */
      const atEnd = async (part: Locator) => {
        const scrolled = await stage.evaluate((pane) => {
          const parts = [pane, pane.querySelector(".kd-stage-primary")];
          for (const each of parts) each?.scrollTo(0, each.scrollHeight);
          return Math.max(...parts.map((each) => each?.scrollTop ?? 0));
        });
        expect(scrolled).toBeGreaterThan(40);
        return part.evaluate((el) => {
          const { x, y, width, height } = el.getBoundingClientRect();
          return el.contains(document.elementFromPoint(x + width / 2, y + height / 2));
        });
      };
      // Split with the expanded dock, over the collapsed one, and alone: each scrolls another way.
      await tall(640);
      expect(await atEnd(pin)).toBe(true);
      await dock.getByRole("button", { name: "Collapse" }).click();
      await tall(400);
      expect(await atEnd(pin)).toBe(true);
      await dock.getByRole("button", { name: "Unpin" }).click();
      await stage.getByRole("tab", { name: /^Deployment Strategy/ }).click();
      expect(await atEnd(pin)).toBe(true);
      await session.screenshot({ path: resolve(shots, `stage-scrolled-${mode}.png`) });

      await stage.getByRole("button", { name: "Comment", exact: true }).click();
      await stage.locator(".kd-surf-pin").first().click();
      const note = stage.getByRole("textbox", { name: /^Comment note for/ });
      expect(await atEnd(note)).toBe(true);
      expect(await atEnd(pin)).toBe(true);
      await session.screenshot({ path: resolve(shots, `stage-scrolled-note-${mode}.png`) });

      await stage.getByRole("button", { name: "Done" }).click();
      // Back up with the keyboard, focus never ends behind the header.
      await stage.getByRole("button", { name: "Copy DSL" }).focus();
      for (let stop = 0; stop < 8; stop++) {
        await fresh.keyboard.press("Shift+Tab");
        const behind = await stage.evaluate((pane) => {
          const at = document.activeElement;
          const head = pane.querySelector(".kd-surf-top");
          if (!at || !head || head.contains(at) || !head.parentElement?.contains(at)) return false;
          return at.getBoundingClientRect().bottom <= head.getBoundingClientRect().bottom;
        });
        expect(behind).toBe(false);
      }
      // Too low for both, the surface gets the room.
      await tall(200);
      expect(await atEnd(pin)).toBe(false);
      await fresh.close();
    },
    30_000,
  );

  it.each(["mocha", "latte"] as const)("keeps the token list inside a narrow surface in %s", async (mode) => {
    const { locator: surf } = await surfaceIn(mode, "Sidebar Header");
    const tokens = surf.getByRole("button", { name: "Tokens" });
    await surf.evaluate((el: HTMLElement) => el.style.setProperty("width", "276px"));
    await tokens.click();
    const [outer, list] = await Promise.all([
      surf.boundingBox(),
      surf.getByRole("region", { name: "Design tokens" }).boundingBox(),
    ]);
    expect(list?.x).toBeGreaterThanOrEqual(outer?.x ?? Number.NaN);
    expect((list?.x ?? 0) + (list?.width ?? 0)).toBeLessThanOrEqual((outer?.x ?? 0) + (outer?.width ?? 0));
    await tokens.click();
    await surf.evaluate((el: HTMLElement) => el.style.removeProperty("width"));
  });

  it.each(["mocha", "latte"] as const)(
    "never draws a tile in a tile, but keeps a mockup's edges in %s",
    async (mode) => {
      const looks = (part: Locator) =>
        part.first().evaluate((el) => {
          const { backgroundColor, borderTopColor, borderTopWidth } = getComputedStyle(el);
          const clear = "rgba(0, 0, 0, 0)";
          return { ground: backgroundColor !== clear, edge: borderTopWidth !== "0px" && borderTopColor !== clear };
        });
      const { locator: layout } = await surfaceIn(mode, "Folder layout");
      expect(await looks(layout.locator(".kd-surf-card"))).toEqual({ ground: true, edge: false });
      expect(await looks(layout.locator(".kd-surf-card .kd-surf-list"))).toEqual({ ground: false, edge: false });
      const { locator: mockup } = await surfaceIn(mode, "Usage card revision");
      expect(await looks(mockup.locator(".kd-surf-frame .kd-surf-card"))).toEqual({ ground: true, edge: true });
    },
  );
});
