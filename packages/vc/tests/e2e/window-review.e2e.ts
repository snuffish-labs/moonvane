import { afterAll, afterEach, describe, expect, it } from "vitest";
import { type App, canRun, closeBrowser, openApp } from "./harness.js";

let app: App | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});
afterAll(closeBrowser);

/** How many elements vc's session view has rendered into the window's stage. */
const viewNodes = (a: App) =>
  a.page.evaluate<number>(`document.querySelectorAll(".kd-window-stage > .kd-window-stage *").length`);
/** Whether the focus is inside vc's session view. */
const focusInView = (a: App) =>
  a.page.evaluate<boolean>(`Boolean(document.activeElement?.closest(".kd-window-stage > .kd-window-stage"))`);

describe.skipIf(!canRun)("end to end: the window's Review tab", () => {
  it("hides the session's view behind it with its keys off, and keeps both", async () => {
    app = await openApp();
    const { page } = app;
    await expect.poll(() => viewNodes(app!)).toBeGreaterThan(0);
    const nodes = await viewNodes(app);
    await page.keyboard.press("Control+Shift+R");
    await expect.poll(() => page.locator(".kd-review").isVisible()).toBe(true);
    // Still mounted (its screens and Live stay loaded), but hidden, and ⌘L no longer reaches its message box.
    expect(await viewNodes(app)).toBeGreaterThanOrEqual(nodes);
    expect(await page.locator(".kd-window-stage > .kd-window-stage").isVisible()).toBe(false);
    await page.keyboard.press("Control+L");
    expect(await focusInView(app)).toBe(false);
    // A mark on the review's element: it survives only if the element does.
    await page.evaluate(`document.querySelector(".kd-review").dataset.mark = "kept"`);
    // The breadcrumb's session name goes back to the session.
    await page.getByRole("navigation", { name: "Where you are" }).getByRole("button").click();
    await expect.poll(() => page.locator(".kd-window-stage > .kd-window-stage").isVisible()).toBe(true);
    expect(await page.locator(".kd-review").isVisible()).toBe(false);
    // The view turns its keys back on in its next render, so press until it has.
    await expect
      .poll(async () => {
        await page.keyboard.press("Control+L");
        return focusInView(app!);
      })
      .toBe(true);
    await page.keyboard.press("Control+Shift+R");
    await expect.poll(() => page.locator(".kd-review").isVisible()).toBe(true);
    expect(await page.locator(".kd-review").getAttribute("data-mark")).toBe("kept");
  });
});
