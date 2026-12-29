import type { Page } from "playwright-core";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { beforeCoordinator } from "../../src/renderer/example/coordinator-data.js";
import { backAfterQuitNow, QUITTING, quitWhileBusy, WAITED } from "../../src/renderer/example/quit-data.js";
import { type Board, builtWindow, writesBesideBoards, writesBesideMochaBoards } from "./compare-boards.js";
import { modelMenu, modeMenu, newSession, now } from "./compare-data.js";

/** Home, a new session, quitting, and what the next launch says beside their boards, part of `npm run compare`. */
builtWindow(4477);

/** A launch where none of 22 sessions came back, for one reason (board Not-back). */
const NOT_BACK = [
  "CSV export for reports",
  "Login redirect loop",
  "Translate the error texts",
  "Upgrade the linter",
  "Round the total once",
  "Faster report list",
  "Sprint board cleanup",
  "Fix the Safari button",
  "Move to the new API",
  "Invoice totals",
  "Keyboard help",
  "Dark mode for mail",
  "Retry failed uploads",
  "Search in archive",
  "Print the receipt",
  "Remove old flags",
  "Sort by last used",
  "Offline banner",
  "Import from Excel",
  "Cache the avatars",
  "Shorter start time",
  "Rename the queue",
];

const notBack: BridgeData = {
  ...beforeCoordinator,
  errors: [
    {
      ...{ id: "e1", title: `${NOT_BACK.length} sessions didn't come back` },
      detail: "MoonVane won't try these again on the next launch.",
      each: NOT_BACK.map((name, i) => ({
        ...{ name, id: `a1b2${i + 10}` },
        why: "Claude Code ended before it was ready: No conversation found with session ID",
      })),
    },
  ],
};

/** Writes two messages that wait for Cart total rounding's turn, and has ⌘Q ask or wait. */
const quits = (phase: "asks" | "waits") => async (p: Page) => {
  const box = p.getByRole("textbox", { name: "Message Claude" });
  for (const text of WAITED) {
    await box.fill(text);
    await box.press("Enter");
  }
  await p.getByText("Then run the checkout tests.").waitFor();
  await p.evaluate((q) => (window as unknown as { quits: (q: unknown) => void }).quits(q), { ...QUITTING, phase });
  await p.getByRole("button", { name: "Quit now" }).waitFor();
};

const BOARDS: Board[] = [
  {
    board: "New-session",
    keys: ["Meta+n"],
    open: (p) => p.getByRole("button", { name: /^Continue / }).waitFor(),
    data: newSession,
  },
  {
    board: "New-session-mode",
    keys: ["Meta+n"],
    open: modeMenu,
    data: beforeCoordinator,
  },
  {
    board: "New-session-model",
    keys: ["Meta+n"],
    open: modelMenu,
    data: beforeCoordinator,
  },
  {
    board: "Not-back",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Show all" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: notBack,
  },
  {
    board: "Not-back-all",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Show all" }).click();
      await p.getByRole("button", { name: "Show less" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: notBack,
  },
  { board: "QA-asks", keys: ["Meta+1"], open: quits("asks"), data: quitWhileBusy(now) },
  { board: "QA-waits", keys: ["Meta+1"], open: quits("waits"), data: quitWhileBusy(now) },
  {
    board: "QA-back",
    keys: ["Meta+1"],
    open: (p) => p.getByText("You quit MoonVane, 6 min in").waitFor(),
    data: backAfterQuitNow(now),
  },
  {
    board: "New-session-folders",
    keys: ["Meta+n"],
    open: async (p) => {
      await p.getByRole("textbox", { name: "Message Claude" }).fill("Make checkout-api send the rounded total");
      for (const key of ["Meta+o", "ArrowDown", "Space"]) await p.keyboard.press(key);
      await p.getByRole("menuitemcheckbox", { name: /^checkout-api/, checked: true }).waitFor();
    },
    data: newSession,
  },
];
writesBesideBoards(BOARDS);

writesBesideMochaBoards([
  {
    board: "First-run",
    keys: [],
    open: (p) => p.getByRole("heading", { name: "What should Claude work on?" }).waitFor(),
    data: { past: [], sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  },
]);
