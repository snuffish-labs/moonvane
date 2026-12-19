import { afterAll, afterEach, describe, expect, it } from "vitest";
import { type App, canRun, closeBrowser, openApp } from "./harness.js";

let app: App | null = null;
afterEach(async () => {
  await app?.close();
  app = null;
});
afterAll(closeBrowser);

describe.skipIf(!canRun)("end to end: the window's New session sheet", () => {
  it("opens blank on Ctrl+N, starts the session and sends it the first message", async () => {
    app = await openApp();
    const { page } = app;
    await page.getByLabel("Message Claude").waitFor();
    await page.keyboard.press("Control+n");
    const sheet = page.getByRole("dialog", { name: "New session" });
    await sheet.getByPlaceholder("What should Claude work on? (optional)").fill("Tidy the readme");
    await page.keyboard.press("Control+Enter");
    await expect.poll(() => sheet.count()).toBe(0);
    await expect.poll(() => page.locator(".kd-chat").getByText("Tidy the readme").count()).toBeGreaterThan(0);
    // Each open starts blank, so ⌘↵ can't send the last message again.
    await page.keyboard.press("Control+n");
    expect(await sheet.getByPlaceholder("What should Claude work on? (optional)").inputValue()).toBe("");
  });
});
