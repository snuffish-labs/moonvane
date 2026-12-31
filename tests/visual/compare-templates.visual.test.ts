import { vi } from "vitest";
import { type Board, builtWindow, writesBesideBoards } from "./compare-boards.js";

// The example's stage data comes with what a start tells its window, and a test file has none.
vi.stubGlobal("window", {});
const { flow, late, onStage } = await import("../../src/renderer/example/stage-data.js");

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
];

writesBesideBoards(BOARDS);
