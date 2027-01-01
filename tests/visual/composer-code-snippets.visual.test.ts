import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { installBridge } from "../../src/renderer/example/bridge.js";
import { home } from "../../src/renderer/example/session-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { browser, builtWindow, url } from "./compare-boards.js";
import { windowReady } from "./window-ready.js";

const shots = resolve(import.meta.dirname, "..", "..", "dist", "screenshots");

builtWindow(4194);

describe("inline and fenced code snippets in the message box", () => {
  it.each([
    ["mocha", "dark"],
    ["latte", "light"],
  ] as const)(
    "renders live inline code and Direction D syntax-coloured code blocks in %s",
    async (mode, colorScheme) => {
      mkdirSync(shots, { recursive: true });
      const page = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      try {
        await page.addInitScript(installBridge, withEntries(home));
        await page.goto(url);
        await windowReady(page);
        await page.keyboard.press("Meta+1");
        const box = page.getByRole("textbox", { name: "Message Claude" });
        await box.waitFor();
        await box.click();
        await page.keyboard.type("Check `useRecall` in Composer.tsx:");
        await page.keyboard.press("Shift+Enter");
        await page.keyboard.type("```ts");
        await page.keyboard.press("Enter");
        await page.keyboard.type("if (!newline && insideOpenFence(before)) {");
        await page.keyboard.press("Enter");
        await page.keyboard.type("  return;");
        await page.keyboard.press("Enter");
        await page.keyboard.type("}");

        await page.locator(".kd-composer-inline").waitFor({ timeout: 5000 });
        await page.locator(".kd-composer-code .kd-code").first().waitFor({ timeout: 5000 });
        expect(await page.locator(".kd-composer-inline").textContent()).toBe("useRecall");
        expect(await page.locator(".kd-composer-code-lang").textContent()).toBe("ts");
        expect(await page.locator(".kd-composer-code-lines").textContent()).toBe("3 lines");
        expect(await page.locator(".kd-composer-code-body").textContent()).toBe(
          "if (!newline && insideOpenFence(before)) {\n  return;\n}",
        );
        expect(await page.locator(".kd-composer-code .kd-code").count()).toBeGreaterThan(0);

        await page.screenshot({
          path: resolve(shots, `composer-code-snippets-${mode}.png`),
          clip: { x: 240, y: 540, width: 1200, height: 360 },
        });
      } finally {
        await page.close();
      }
    },
  );
});
