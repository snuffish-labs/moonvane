import { afterAll, expect, it } from "vitest";
import { canRun, closeBrowser, frame, openApp } from "./harness.js";

afterAll(closeBrowser);

/**
 * Klådler's single keys reach its window from inside a screen too (decision 0016): a screen's frame keeps its own
 * keys, so vc hands : (the command line) and f (hints) on to the page's window, as it does ?.
 */
it.skipIf(!canRun)(
  "opens the command line and hints with focus in a screen",
  async () => {
    const { page, hub } = await openApp();
    hub.setAuth("subscription");
    void hub.screens.show(
      "a.html",
      "<h2>A</h2><div class='options'><div class='option' data-choice='a'><h3>One</h3></div></div>",
    );
    const inScreen = async () => {
      await frame(page).getByText("One").click();
      expect(await page.evaluate("document.activeElement?.tagName")).toBe("IFRAME");
    };
    await inScreen();
    await page.keyboard.press(":");
    await page.getByRole("combobox", { name: "Command" }).waitFor();
    expect(await page.locator(".kd-mode").textContent()).toBe("COMMAND");
    await page.keyboard.press("Escape");
    await inScreen();
    await page.keyboard.press("f");
    await expect.poll(() => page.locator(".kd-hint").count()).toBeGreaterThan(0);
    expect(await page.locator(".kd-mode").textContent()).toBe("HINTS");
  },
  60_000,
);
