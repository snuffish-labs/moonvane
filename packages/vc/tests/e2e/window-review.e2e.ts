import { afterAll, afterEach, describe, expect, it } from "vitest";
import { canRun, closeBrowser, openApp, type App } from "./harness.js";

let app: App | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});
afterAll(closeBrowser);

/** How many elements vc's session view has rendered into the window's stage. */
const viewNodes = (a: App) => a.page.evaluate<number>(`document.querySelectorAll(".kd-window-stage > .kd-window-stage *").length`);

describe.skipIf(!canRun)("end to end: the window's Review tab", () => {
  it("unmounts the session's view behind it, and keeps it mounted behind Session", async () => {
    app = await openApp();
    const { page } = app;
    await expect.poll(() => viewNodes(app!)).toBeGreaterThan(0);
    await page.keyboard.press("Control+Shift+R");
    await expect.poll(() => page.locator(".kd-review").isVisible()).toBe(true);
    expect(await viewNodes(app)).toBe(0);
    // A mark on the review's element: it survives only if the element does.
    await page.evaluate(`document.querySelector(".kd-review").dataset.mark = "kept"`);
    await page.getByRole("button", { name: "Session", exact: true }).click();
    await expect.poll(() => viewNodes(app!)).toBeGreaterThan(0);
    expect(await page.locator(".kd-review").isVisible()).toBe(false);
    await page.keyboard.press("Control+Shift+R");
    await expect.poll(() => page.locator(".kd-review").isVisible()).toBe(true);
    expect(await page.locator(".kd-review").getAttribute("data-mark")).toBe("kept");
  });
});
