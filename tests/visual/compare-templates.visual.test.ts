import { vi } from "vitest";
import { type Board, builtWindow, writesBesideBoards } from "./compare-boards.js";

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
