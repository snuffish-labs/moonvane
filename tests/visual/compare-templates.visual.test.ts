import { resolve } from "node:path";
import axe from "axe-core";
import { expect, it, vi } from "vitest";
import { installBridge } from "../../src/renderer/example/bridge.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { type Board, browser, builtWindow, out, url, writesBesideBoards } from "./compare-boards.js";
import { windowReady } from "./window-ready.js";

// The example's stage data comes with what a start tells its window, and a test file has none.
vi.stubGlobal("window", {});
const { flow, late, onStage } = await import("../../src/renderer/example/stage-data.js");
const { inWorktree, shopTemplates } = await import("../../src/renderer/example/templates-data.js");

/** Surface templates beside their boards (plan LB), part of `npm run compare`. */
builtWindow(4534);

const SHIPS = "How does an order ship, and which ones were late last week?";
const answered = onStage(
  "How orders ship",
  SHIPS,
  "Most ship the same day. Wednesday was the slow one.",
  flow(),
  late(),
);

/** The session with its two answers on the stage. */
const onTheStage: Board["open"] = async (p) => {
  await p.locator(".kd-session").first().click();
  await p.locator(".kd-stage .kd-surf").first().waitFor();
};

const BOARDS: Board[] = [
  {
    board: "LB-save",
    keys: [],
    data: answered,
    open: async (p) => {
      await onTheStage(p);
      await p.getByRole("button", { name: "Save as template" }).click();
      await p.getByRole("textbox", { name: "Name" }).fill("Late orders by week");
      await p
        .getByRole("textbox", { name: "When to use it" })
        .fill("Shipped and late orders a day as bars, and the day that stands out.");
    },
  },
  {
    board: "LB-stage",
    keys: [],
    data: { ...answered, templates: shopTemplates() },
    open: async (p) => {
      await onTheStage(p);
      await p.getByRole("tab", { name: "Templates" }).click();
      await p.locator(".kd-template-picture-page .kd-chart, .kd-template-picture-page svg").first().waitFor();
    },
  },
  {
    board: "LB-save-worktree",
    keys: [],
    data: inWorktree(answered),
    open: async (p) => {
      // The example refuses every save, and this one is done: the sheet is open again, for the same name.
      await p.addInitScript(() => {
        const { moonvane } = window as unknown as { moonvane: { saveTemplate: () => Promise<string> } };
        moonvane.saveTemplate = async () => ".moonvane/surfaces/late-orders-by-week.kdl";
      });
      await p.reload();
      await onTheStage(p);
      const sheet = () => p.getByRole("button", { name: "Save as template" }).click();
      await sheet();
      await p.getByRole("textbox", { name: "Name" }).fill("Late orders by week");
      await p.keyboard.press("Enter");
      await p.locator(".kd-save-template").waitFor({ state: "detached" });
      await sheet();
    },
  },
  {
    board: "LB-stage-worktree",
    keys: [],
    data: inWorktree(answered),
    open: async (p) => {
      await onTheStage(p);
      await p.getByRole("tab", { name: "Templates" }).click();
      await p.locator(".kd-template-picture-page svg, .kd-template-picture-page p").first().waitFor();
    },
  },
  {
    board: "LB-home",
    keys: [],
    data: { ...answered, templates: shopTemplates() },
    open: async (p) => {
      await p.getByRole("button", { name: /^New session/ }).click();
      await p.getByRole("button", { name: /^Late orders by week/ }).click();
      await p.getByRole("textbox", { name: "Message Claude" }).fill("For week 52");
      await p.locator(".kd-template-picture-page svg").first().waitFor();
    },
  },
];

writesBesideBoards(BOARDS);

it.each(["dark", "light"] as const)(
  "shows a worktree template with a mistake in its branch group, in %s",
  async (colorScheme) => {
    const base = inWorktree(answered);
    const worktree = base.templates?.shelves.worktree;
    if (!base.templates || !worktree) throw new Error("The example has no worktree shelf");
    const broken = {
      ...{ file: "refund-summary.kdl", name: "Refund summary", when: null, told: true, changed: 1, used: null },
      problem: { message: "Expected '}' before end of surface", line: 4, col: 12 },
    };
    const data = {
      ...base,
      templates: {
        ...base.templates,
        shelves: {
          ...base.templates.shelves,
          worktree: { ...worktree, templates: [...worktree.templates, broken] },
        },
      },
    };
    const page = await browser.newPage({ colorScheme, viewport: { width: 1440, height: 900 } });
    await page.addInitScript(installBridge, withEntries(data));
    await page.goto(url);
    await windowReady(page);
    await onTheStage(page);
    await page.getByRole("tab", { name: "Templates" }).click();
    await page.getByText("Has a mistake").waitFor();
    await page.addScriptTag({ content: axe.source });
    const { violations } = (await page.evaluate("axe.run('.kd-stage')")) as axe.AxeResults;
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
    await page.screenshot({ path: resolve(out, "build", `LB-stage-worktree-mistake-${colorScheme}.png`) });
    await page.close();
  },
);
