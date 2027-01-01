import { resolve } from "node:path";
import axe from "axe-core";
import { expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { FOLDER, hello, start, waiting } from "../../src/renderer/example/demo-data.js";
import { LATE_ID, shopDrafts } from "../../src/renderer/example/drafts-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { browser, builtWindow, out, url, writesBesideBoards } from "./compare-boards.js";
import { windowReady } from "./window-ready.js";

/** The Drafts shelf and the view for making a template beside their boards, part of `npm run compare`. */
builtWindow(4531);

// The example's surfaces are made for a page, and name its window as they load.
const page = globalThis as { window?: unknown };
page.window ??= {};
const { libraryShelves } = await import("../../src/renderer/example/library-data.js");
delete page.window;

const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
const now = Date.now();
const [late] = shopDrafts(now);
const data: BridgeData = { ...start, waiting, templates: libraryShelves(now), templateDrafts: shopDrafts(now) };

const MAKING = "making";
const talk = hello(FOLDER, late?.asked ?? "", 12_000, false);
/** The window once the draft's session is open, which is the same talk as in the view. */
const making: BridgeData = {
  ...data,
  sessions: [
    ...data.sessions,
    {
      ...{ id: MAKING, title: "New template", cwd: FOLDER, link: "link-making", state: "running" },
      ...{ startedAt: now, makes: LATE_ID },
    },
  ],
  said: {
    ...data.said,
    [MAKING]: [
      {
        ...talk,
        messages: [
          ...talk.messages,
          {
            ...{ id: "a1", role: "assistant" },
            parts: [
              {
                type: "text",
                content: "Here is the draft, with last week's orders in it. What should the line under the bars say?",
              },
            ],
          },
        ],
      },
    ],
  },
};

const DRAFTS = "Meta+Shift+y";
const drafts = ".kd-library-shelves .kd-tab";

writesBesideBoards([
  {
    ...{ board: "LB-drafts", keys: [DRAFTS], data },
    open: async (page) => {
      await page.locator(drafts, { hasText: "Drafts" }).click();
      await page.getByRole("button", { name: "Late orders by week" }).focus();
      await page.getByText("Wednesday stands out").waitFor();
    },
  },
  {
    ...{ board: "LB-drafts-pictures", keys: [DRAFTS], data },
    open: async (page) => {
      await page.locator(drafts, { hasText: "Drafts" }).click();
      await page.getByRole("button", { name: "Late orders by week" }).focus();
      await page.keyboard.press("v");
      await page.getByText("Wednesday stands out").last().waitFor();
    },
  },
  {
    ...{ board: "LB-make-view", keys: [DRAFTS], data: making },
    open: async (page) => {
      await page.locator(drafts, { hasText: "Drafts" }).click();
      await page.getByRole("button", { name: "Late orders by week" }).focus();
      await page.keyboard.press("Enter");
      await page.getByText("What should the line under the bars say?").waitFor();
      await page.getByText("Wednesday stands out").last().waitFor();
    },
  },
]);

it.each(["dark", "light"] as const)("reads well and has a name for each part, in %s", async (colorScheme) => {
  const page = await browser.newPage({ colorScheme, viewport: { width: 1440, height: 900 }, userAgent: MAC });
  const reads = async (what: string) => {
    await page.addScriptTag({ content: axe.source });
    const { violations } = (await page.evaluate("axe.run('.kd-library')")) as axe.AxeResults;
    expect(violations.map((v) => `${what} ${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
  };
  await page.addInitScript(installBridge, withEntries(making));
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press(DRAFTS);
  await page.locator(drafts, { hasText: "Drafts" }).click();
  await page.getByText("Wednesday stands out").last().waitFor();
  await reads("list");
  await page.getByRole("button", { name: "Late orders by week" }).focus();
  await page.keyboard.press("v");
  await reads("pictures");
  await page.getByRole("button", { name: "Open as a view" }).click();
  for (const side of ["Steps", "Source", "What it asks for"]) {
    await page.locator(".kd-segment", { hasText: side }).click();
    await reads(side);
    await page.screenshot({ path: resolve(out, "build", `LB-make-${side.split(" ").at(-1)}-${colorScheme}.png`) });
  }
  await page.getByRole("button", { name: "Finish later" }).click();
  await page.getByRole("button", { name: "New template", exact: true }).click();
  await page.getByText("Nothing is drawn yet").waitFor();
  await reads("new");
  await page.screenshot({ path: resolve(out, "build", `LB-make-new-${colorScheme}.png`) });
  await page.close();
});
