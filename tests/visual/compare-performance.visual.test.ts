import axe from "axe-core";
import { expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { cartChecklist, cartHello } from "../../src/renderer/example/cart.js";
import { performanceDay } from "../../src/renderer/example/performance-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { browser, builtWindow, url, writesBesideBoards } from "./compare-boards.js";
import { pickMore } from "./more.js";
import { windowReady } from "./window-ready.js";

/** Performance and the line at the sidebar's foot beside their boards, part of `npm run compare`. */
builtWindow(4517);

const now = Date.now();
const { day, hour, usedNow, sessions } = performanceDay(now);
const data: BridgeData = {
  ...{ past: [], sessions, waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  ...{ performance: { day, hour }, usedNow },
  said: { "1": [{ ...cartHello(now, true), checklist: cartChecklist(4) }] },
};

writesBesideBoards([
  {
    ...{ board: "PM-lanes", keys: [], data },
    open: async (page) => {
      await pickMore(page, "Performance");
      const view = page.getByRole("region", { name: "Performance", exact: true });
      await view.getByText("Today").click();
      await view.getByRole("button", { name: "Cart total rounding" }).click();
      await page.keyboard.press("o");
      await page.keyboard.press("n");
      await page.keyboard.press("[");
      await view.getByText("The window stood still for 640 ms").waitFor();
      await view.getByRole("button", { name: "Window", exact: true }).focus();
    },
  },
  {
    ...{ board: "PM-foot", keys: ["Meta+1"], data },
    open: async (page) => {
      await page.locator(".kd-noted").getByText("4 of 8").waitFor();
      // The board stands at the top of the chat.
      await page.locator(".kd-chat").evaluate((log) => {
        log.scrollTop = 0;
      });
      await page.getByRole("button", { name: /^Performance: CPU/ }).hover();
      await page.getByText("MoonVane itself").waitFor();
    },
  },
]);

it.each(["dark", "light"] as const)("reads well and has a name for each part, in %s", async (colorScheme) => {
  const page = await browser.newPage({ colorScheme, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" });
  await page.addInitScript(installBridge, withEntries(data));
  await page.goto(url);
  await windowReady(page);
  await pickMore(page, "Performance");
  await page.getByText("MoonVane, 4").waitFor();
  await page.addScriptTag({ content: axe.source });
  for (const part of [".kd-performance", ".kd-performance-foot"]) {
    const { violations } = (await page.evaluate(`axe.run('${part}')`)) as axe.AxeResults;
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  }
  await page.close();
});
