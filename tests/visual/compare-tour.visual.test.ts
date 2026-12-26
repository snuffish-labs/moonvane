import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Page } from "playwright-core";
import { describe, it } from "vitest";
import { start, waiting } from "../../src/renderer/example/demo-data.js";
import { settings } from "../../src/renderer/example/settings-data.js";
import { FEATURE_GROUPS } from "../../src/renderer/tour/features/index.js";
import { NEEDS_YOU } from "../../src/renderer/tour/features/needs-you.js";
import { isNoticed } from "../../src/renderer/tour/marks.js";
import { builtPages } from "./diff-page.js";
import { drawn } from "./drawn.js";
import { sideBySide } from "./side-by-side.js";

/** The Tour's part of `npm run compare`: its boards beside the build. */
const root = resolve(import.meta.dirname, "..", "..");
const boards = resolve(root, "docs", "design", "boards");
const out = resolve(root, "dist", "screenshots", "compare");
const open = builtPages(4205);

/** Puts the build's picture beside the board's. */
async function compare(page: Page, name: string) {
  await drawn(page);
  mkdirSync(resolve(out, "build"), { recursive: true });
  const build = await page.screenshot({ path: resolve(out, "build", `${name}.png`) });
  await sideBySide(page, name, readFileSync(resolve(boards, `${name}.png`)), build, resolve(out, `${name}.png`));
}

const features = FEATURE_GROUPS.flatMap((g) => g.features);
const needsYou = ["the-queue", "filter-what-waits", "answer-with-keys", "next-card", "comments-on-your-pull-requests"];
/** As the board has them: these of Needs you and some of the rest tried, 148 not, and one new. */
const tourMarks = {
  tried: Object.fromEntries(
    [
      ...needsYou,
      ...features
        .filter((f) => isNoticed(f) && !NEEDS_YOU.features.includes(f))
        .slice(0, features.filter(isNoticed).length - 148 - needsYou.length)
        .map((f) => f.id),
    ].map((id) => [id, "2026-12-26"]),
  ),
  known: features.map((f) => f.id).filter((id) => id !== "earlier"),
};

describe.each(["mocha", "latte"] as const)("the Tour in %s", (mode) => {
  it("has its way in in the sidebar, as TR-entry has it", async () => {
    const page = await open(mode, "mac", { ...start, waiting, settings });
    await page.keyboard.press("Meta+0");
    await page.getByRole("heading", { name: "Needs you" }).waitFor();
    await compare(page, `TR-entry-${mode}`);
  });

  it("lists every feature and says why one isn't demonstrated, as TR-listed has it", async () => {
    const page = await open(mode, "mac", { ...start, waiting, settings });
    await page.keyboard.press("Meta+1");
    await page.getByRole("button", { name: /^Tour/ }).click();
    await page.getByRole("button", { name: /^Outside the window/ }).click();
    await page.getByRole("button", { name: "Dock menu" }).click();
    await page.getByRole("heading", { name: "Dock menu" }).waitFor();
    await compare(page, `TR-listed-${mode}`);
  });

  it("finds a feature, as TR-find has it", async () => {
    const page = await open(mode, "mac", { ...start, waiting, settings });
    await page.keyboard.press("Meta+1");
    await page.getByRole("button", { name: /^Tour/ }).click();
    await page.getByRole("searchbox", { name: "Find a feature" }).waitFor();
    await page.keyboard.press("Meta+f");
    await page.keyboard.type("undo");
    await page.getByRole("heading", { name: "Undo an answer" }).waitFor();
    // The board has the focus out of the field, as after a click on the feature.
    await page.getByRole("button", { name: "Undo an answer" }).click();
    await compare(page, `TR-find-${mode}`);
  });

  it.each([
    { board: "TR-play", group: /^Needs you/, feature: "Undo an answer", step: 3, of: 3 },
    { board: "TR-marks", group: /^Needs you/, feature: "Undo an answer", step: 3, of: 3, marked: { tourMarks } },
    { board: "TR-coordinator", group: /^Coordinator/, feature: "Its proposal of sessions", step: 1, of: 4 },
  ])("plays $feature, as $board has it", async ({ board, group, feature, step, of, marked }) => {
    const page = await open(mode, "mac", { ...start, waiting, settings, ...marked });
    await page.keyboard.press("Meta+1");
    await page.getByRole("button", { name: /^Tour/ }).click();
    await page.getByRole("searchbox", { name: "Find a feature" }).waitFor();
    await page.getByRole("button", { name: group }).last().click();
    await page.getByRole("button", { name: feature }).click();
    const line = page.getByRole("region", { name: "Example" });
    await line.getByText(`1 of ${of}`).waitFor();
    // Nothing goes on by itself with less motion.
    for (let at = 1; at < step; at++) {
      await page.keyboard.press("ArrowRight");
      await page.locator('.kd-tour-room[aria-busy="false"]').waitFor();
    }
    await line.getByText(`${step} of ${of}`).waitFor();
    // By the Tour's own word: a look into the frame would count as the user going there.
    await page.locator('.kd-tour-room[aria-busy="false"]').waitFor();
    await compare(page, `${board}-${mode}`);
  });

  it.each(["TR-paused", "TR-pointer"])(
    "has a pointer play it, and asks how to go on when you press on it, as %s has it",
    async (board) => {
      const page = await open(mode, "mac", { ...start, waiting, settings });
      await page.keyboard.press("Meta+1");
      await page.getByRole("button", { name: /^Tour/ }).click();
      await page.getByRole("searchbox", { name: "Find a feature" }).waitFor();
      await page
        .getByRole("button", { name: /^In a session/ })
        .last()
        .click();
      await page.getByRole("button", { name: "Queue a message" }).click();
      const line = page.getByRole("region", { name: "Example" });
      const there = page.locator('.kd-tour-room[aria-busy="false"]');
      await there.waitFor();
      await page.keyboard.press("ArrowRight");
      await page.frameLocator(".kd-tour-room > iframe").locator(".kd-played-keys > kbd").first().waitFor();
      await line.getByRole("button", { name: "Pause the demonstration" }).click();
      const goOn = line.getByRole("button", { name: "Go on" });
      await goOn.waitFor();
      if (board === "TR-paused") return compare(page, `${board}-${mode}`);
      await goOn.click();
      await there.waitFor();
      // Playwright's looks into the frame let it take the keyboard, which the Tour's keys need.
      await line.getByRole("button", { name: /^Next/ }).click();
      await line.getByText("Played", { exact: true }).waitFor();
      await compare(page, `${board}-${mode}`);
    },
  );
});
