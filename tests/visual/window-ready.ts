import type { Page } from "playwright-core";

/** Waits until the window, opened with `installBridge`, has its fonts and hears keys: one pressed before that is lost. */
export async function windowReady(page: Page): Promise<void> {
  await page.evaluate("document.fonts.ready");
  await page.waitForFunction("window.hearsKeys");
}
