import type { Page } from "playwright-core";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { beforeCoordinator } from "../../src/renderer/example/coordinator-data.js";
import {
  backAfterQuitNow,
  backWhileBusy,
  QUITTING,
  quitWhileBusy,
  WAITED,
} from "../../src/renderer/example/quit-data.js";
import type { Waiting } from "../../src/shared/cards.js";
import type { Schedule } from "../../src/shared/schedule.js";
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

/** Writes two messages that wait for Cart total rounding's turn. */
const writesTwo = async (p: Page) => {
  const box = p.getByRole("textbox", { name: "Message Claude" });
  for (const text of WAITED) {
    await box.fill(text);
    await box.press("Enter");
  }
  await p.getByText("Then run the checkout tests.").waitFor();
};

/** Has ⌘Q ask or wait while they do. */
const quits = (phase: "asks" | "waits") => async (p: Page) => {
  await writesTwo(p);
  await p.evaluate((q) => (window as unknown as { quits: (q: unknown) => void }).quits(q), { ...QUITTING, phase });
  await p.getByRole("button", { name: "Quit now" }).waitFor();
};

/** Runs every day at 07:30, the next time tomorrow. */
const crashReports: Schedule = {
  ...{ id: "crashes", message: "Read new crash reports", folder: "/Users/me/work/checkout-api", folders: [] },
  ...{ mode: "default", model: null, worktree: false, when: { days: [0, 1, 2, 3, 4, 5, 6], time: "07:30" } },
  next: new Date().setHours(24 + 7, 30, 0, 0),
};

/** One that is due while the usage limit is full, and one whose last time was skipped. */
const heldBack: Schedule[] = [
  {
    ...crashReports,
    ...{ id: "update", message: "Update the dependencies, run the tests and tell me what broke" },
    ...{ folder: "/Users/me/work/shop-web", when: { days: [1, 2, 3, 4, 5], time: "08:00" } },
    next: now - 60 * 60_000,
  },
  { ...crashReports, skipped: { at: new Date().setHours(7, 30, 0, 0), waited: true } },
];

/** A schedule whose latest run is done, among the sessions, with the runs before it in History. */
const ran: BridgeData = {
  ...newSession,
  sessions: [
    ...newSession.sessions.slice(0, 1),
    {
      ...{ id: "4", title: "Read new crash reports", cwd: "/Users/me/work/checkout-api", schedule: "crashes" },
      ...{ state: "running", startedAt: now - 2 * 60 * 60_000, done: true, doneByClaude: now - 2 * 60 * 60_000 },
    },
  ],
  schedules: [{ ...crashReports, earlier: 6 }],
};

/** The same while that run waits for you, so another can't start. */
const install: Waiting["card"] = { id: "a", kind: "approval", tool: "Bash", detail: "npm install", rule: null };
const waitsForYou: BridgeData = {
  ...ran,
  sessions: ran.sessions.map(({ done: _, doneByClaude: __, ...session }) => session),
  waiting: [{ sessionId: "4", since: now - 60_000, card: install }],
  said: {
    "4": [
      {
        ...{ type: "hello", auth: "subscription", messages: [], cards: [install], openScreens: [], busy: true },
        ...{ handover: null, stopped: false },
      },
    ],
  },
  goes: { crashes: "waits" },
};

const BOARDS: Board[] = [
  {
    board: "New-session",
    keys: ["Meta+n"],
    open: (p) => p.getByRole("button", { name: /^Continue / }).waitFor(),
    data: newSession,
  },
  ...(["starting", "ready"] as const).map((early) => ({
    board: `New-session-${early}`,
    keys: ["Meta+n"],
    open: async (p: Page) => {
      await p.getByRole("button", { name: /^Continue / }).waitFor();
      await p.getByRole("button", { name: /^When it starts/ }).waitFor();
      await p.getByRole("textbox", { name: "Message Claude" }).fill("Round the order total once, ");
      // The board was drawn 2 seconds into the start.
      const shows = early === "ready" ? "Claude Code is ready in shop-web" : "· 2s";
      await p.locator(".kd-home-early", { hasText: shows }).waitFor();
    },
    data: { ...newSession, early },
  })),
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
  { board: "QA-moves", keys: ["Meta+1"], open: writesTwo, data: backWhileBusy(now, "quit") },
  { board: "QA-crash", keys: ["Meta+1"], open: writesTwo, data: backWhileBusy(now, "crash") },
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
  {
    board: "New-session-when",
    keys: ["Meta+n"],
    open: async (p) => {
      const task = "Update the dependencies, run the tests and tell me what broke";
      await p.getByRole("textbox", { name: "Message Claude" }).fill(task);
      await p.getByRole("button", { name: /^When it starts/ }).click();
      await p.keyboard.press("4");
      await p.getByText("weekdays at 08:00").waitFor();
      await p.getByRole("button", { name: /^Read new crash reports/ }).waitFor();
    },
    data: { ...newSession, schedules: [crashReports] },
  },
  {
    board: "Schedule-trust",
    keys: ["Meta+n"],
    open: async (p) => {
      await p.getByRole("textbox").fill("Update the dependencies, run the tests and tell me what broke");
      await p.getByRole("button", { name: /^When it starts/ }).click();
      await p.getByRole("button", { name: /^Weekdays/ }).click();
      await p.getByRole("button", { name: /^Schedule/ }).click();
      await p.getByRole("button", { name: /^Trust and schedule/ }).waitFor();
    },
    data: {
      ...newSession,
      schedules: [crashReports],
      trustAsk: { hooks: 1, mcpServers: 1, files: 2, unreadable: 0, fingerprint: "f1" },
    },
  },
  {
    board: "Scheduled-run",
    keys: ["Meta+n"],
    open: async (p) => {
      await p.getByRole("button", { name: /^Scheduled, ?Read new crash reports/ }).waitFor();
      await p.getByText("6 earlier runs in History").waitFor();
    },
    data: ran,
  },
  {
    board: "Scheduled",
    keys: ["Meta+n"],
    open: (p) => p.getByRole("button", { name: /Waits for the usage limit/ }).waitFor(),
    data: { ...newSession, schedules: heldBack, limitOpens: new Date().setHours(14, 10, 0, 0) },
  },
  {
    board: "Scheduled-not-over",
    keys: ["Meta+n"],
    open: async (p) => {
      await p.getByText("6 earlier runs in History").click();
      await p.getByRole("menuitem", { name: /^Run now/ }).waitFor();
    },
    data: waitsForYou,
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
