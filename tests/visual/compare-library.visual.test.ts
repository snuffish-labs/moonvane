import { resolve } from "node:path";
import axe from "axe-core";
import { expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { start, waiting } from "../../src/renderer/example/demo-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { browser, builtWindow, out, url, writesBesideBoards } from "./compare-boards.js";
import { windowReady } from "./window-ready.js";

/** The Library beside its boards, as a list and as pictures, part of `npm run compare`. */
builtWindow(4518);

// The example's surfaces are made for a page, and name its window as they load.
const page = globalThis as { window?: unknown };
page.window ??= {};
const { libraryShelves } = await import("../../src/renderer/example/library-data.js");
delete page.window;

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
const data: BridgeData = { ...start, waiting, templates: libraryShelves(Date.now()) };

writesBesideBoards([
  {
    ...{ board: "LB-library-list", keys: ["Meta+Shift+y"], data },
    open: async (page) => {
      await page.getByRole("button", { name: "Late orders by week" }).focus();
      await page.getByText("Wednesday stands out").waitFor();
    },
  },
  {
    ...{ board: "LB-library-pictures", keys: ["Meta+Shift+y"], data },
    open: async (page) => {
      await page.getByRole("button", { name: "Late orders by week" }).focus();
      await page.keyboard.press("v");
      await page.locator(".kd-library-picture .kd-surf").nth(4).waitFor();
      await page.getByText("Wednesday stands out").last().waitFor();
    },
  },
]);

it.each(["dark", "light"] as const)("reads well and has a name for each part, in %s", async (colorScheme) => {
  const page = await browser.newPage({ colorScheme, userAgent: MAC });
  await page.addInitScript(installBridge, withEntries(data));
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+Shift+y");
  for (const mode of ["list", "pictures"]) {
    await page.getByText("Wednesday stands out").last().waitFor();
    await page.addScriptTag({ content: axe.source });
    const { violations } = (await page.evaluate("axe.run('.kd-library')")) as axe.AxeResults;
    expect(violations.map((v) => `${mode} ${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
    await page.keyboard.press("v");
  }
  await page.close();
});

// No board draws these two shelves, so their pictures stand alone, for whoever looks the change over.
it.each(["dark", "light"] as const)("shows a kit's macros and tokens, in %s", async (colorScheme) => {
  const page = await browser.newPage({ colorScheme, viewport: { width: 1440, height: 900 }, userAgent: MAC });
  await page.addInitScript(installBridge, withEntries(data));
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Meta+Shift+y");
  for (const shelf of ["Macros", "Tokens"]) {
    await page.locator(".kd-library-shelves .kd-tab", { hasText: shelf }).click();
    await page.getByRole("button", { name: shelf === "Macros" ? "stat" : "--brand", exact: true }).focus();
    await page.addScriptTag({ content: axe.source });
    const { violations } = (await page.evaluate("axe.run('.kd-library')")) as axe.AxeResults;
    expect(violations.map((v) => `${shelf} ${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
    await page.screenshot({ path: resolve(out, "build", `LB-library-${shelf.toLowerCase()}-${colorScheme}.png`) });
  }
  await page.close();
});
