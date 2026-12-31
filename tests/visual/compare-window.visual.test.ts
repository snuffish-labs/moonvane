import type { Page } from "playwright-core";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import { changeToAllow } from "../../src/renderer/example/change-data.js";
import { historyPast } from "../../src/renderer/example/history-data.js";
import { pastPlan, phaseSessions, planPast } from "../../src/renderer/example/plans-data.js";
import {
  commandsWait,
  deletedFile,
  keptWorktrees,
  newerFiles,
  sharedFolder,
  switchedBranch,
} from "../../src/renderer/example/together-data.js";
import { type Board, builtWindow, writesBesideBoards, writesBesideMochaBoards } from "./compare-boards.js";
import { now, past, quiet, sessions } from "./compare-data.js";

/** Needs you, History, the keys, empty and failed views, and changed files beside their boards, part of `npm run compare`. */
builtWindow(4478);

/** The files have changed since Review read them, which it looks for every five seconds. */
const newerWaits = async (p: Page) => {
  await p.locator(".kd-review-file").first().waitFor();
  await p.getByRole("button", { name: "Show the newest" }).waitFor({ timeout: 15_000 });
};

const changes = (p: Page) => p.locator(".kd-needs-open .kd-change").waitFor();

/** The C-queue board's Needs you, which the Space leader's board opens over too. */
const queue: BridgeData = {
  past,
  sessions,
  waiting: [
    {
      sessionId: "1",
      since: Date.now() - 2 * 60_000,
      card: {
        id: "q",
        kind: "question",
        questions: [
          {
            question: "Which layout should the session list use?",
            header: "Layout",
            multiSelect: false,
            options: [
              { label: "Grouped by project", description: "Projects as headings, sessions under each." },
              {
                label: "One list, waiting first (Recommended)",
                description: "Sorted by state; the project is on each row.",
              },
              { label: "Pinned plus recent", description: "Pin what you care about; the rest by time." },
            ],
          },
        ],
      },
    },
    {
      sessionId: "2",
      since: Date.now() - 60_000,
      card: { id: "a", kind: "approval", tool: "Bash", detail: "npm test -- sheet", rule: null },
    },
  ],
  inbox: { state: "signed-out" },
  diffs: [],
};

/** Help on Needs you, at its last part: the open card. */
const helpOnTheCard = async (p: Page) => {
  await p.getByText("Pinned plus recent").waitFor();
  await p.keyboard.press("Shift+F1");
  await p.getByRole("note", { name: "What waits here" }).waitFor();
  await p.keyboard.press("Shift+Tab");
  await p.getByRole("note", { name: "Answer a card" }).waitFor();
};

/** Needs you with an approval and two questions Claude asked in the chats (board 5A of the While you're away canvas). */
const askedQueue: BridgeData = {
  ...queue,
  sessions: sessions.map((s) => {
    if (s.id === "3")
      return { ...s, asked: { question: "Which account may I use as a test?", at: Date.now() - 130 * 60_000 } };
    if (s.id === "4")
      return {
        ...s,
        asked: { question: "Should the limit be a setting or a constant?", at: Date.now() - 34 * 60_000 },
      };
    return s;
  }),
  waiting: queue.waiting.slice(1),
};

/** Opens History with a list that throws, so it can't be drawn. */
const failHistory = async (p: Page) => {
  await p.evaluate(`moonvane.history.list = () => {
    throw new TypeError("Cannot read properties of undefined (reading 'lastModified')");
  }`);
  await p.keyboard.press("Meta+h");
  await p.getByRole("heading", { name: "History couldn't be shown" }).waitFor();
};

const BOARDS: Board[] = [
  { board: "AC-edit", keys: ["Meta+0"], open: changes, data: changeToAllow(now, false) },
  { board: "AC-new", keys: ["Meta+0"], open: changes, data: changeToAllow(now, true) },
  { board: "RN-newer", keys: ["Meta+1", "Shift+Meta+r"], open: newerWaits, data: newerFiles(now) },
  {
    board: "RN-shared",
    keys: ["Meta+1", "Shift+Meta+r"],
    open: (p) => p.getByText("Others in this folder, 1").waitFor(),
    data: sharedFolder(now),
  },
  {
    board: "RN-deleted",
    keys: ["Meta+1", "Shift+Meta+r"],
    open: (p) => p.getByRole("button", { name: "Bring the file back" }).waitFor(),
    data: deletedFile(now),
  },
  {
    board: "RN-branch",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("This folder is on refund-emails now, not main.").waitFor();
      await p.getByText("1 subagent works").waitFor();
    },
    data: switchedBranch(now),
  },
  {
    board: "RN-commands",
    keys: ["Meta+0"],
    open: (p) => p.getByText("npm run seed").waitFor(),
    data: commandsWait(now),
  },
  {
    board: "RN-kept",
    keys: ["Meta+h"],
    open: (p) => p.getByText("Its worktree is kept:").waitFor(),
    data: keptWorktrees(now),
  },
  {
    board: "C-queue",
    keys: ["Meta+0"],
    open: (p) => p.getByRole("heading", { name: "Needs you" }).waitFor(),
    data: queue,
  },
  {
    // The way to help at the view's foot, which the boards from before lack.
    board: "HL-rest",
    keys: ["Meta+0"],
    open: (p) => p.getByRole("button", { name: "help" }).waitFor(),
    data: queue,
  },
  {
    board: "HL-on",
    keys: ["Meta+0"],
    open: helpOnTheCard,
    data: queue,
  },
  {
    board: "HL-more",
    keys: ["Meta+0"],
    open: async (p) => {
      await helpOnTheCard(p);
      await p.keyboard.press("Enter");
      await p.getByText("For a question, pick an option").waitFor();
    },
    data: queue,
  },
  {
    // The sketch of the group alone, beside the whole window.
    board: "AW-asked",
    keys: ["Meta+0", "j"],
    open: (p) => p.getByRole("button", { name: /^Answer/ }).waitFor(),
    data: askedQueue,
  },
  {
    board: "K-leader",
    // Needs you puts focus on its open card, where Space opens the leader rather than pressing anything.
    keys: ["Meta+0", " "],
    open: (p) => p.getByRole("dialog", { name: "Space: what comes next" }).waitFor(),
    data: queue,
  },
  {
    board: "K-command",
    keys: ["Meta+0", ":", "s", "e"],
    open: (p) => p.getByRole("listbox", { name: "Commands" }).waitFor(),
    data: queue,
  },
  {
    board: "K-hints",
    keys: ["Meta+0", "f"],
    open: (p) => p.locator(".kd-hint").first().waitFor(),
    data: queue,
  },
  {
    board: "F-Empty-Needs",
    keys: ["Meta+0"],
    open: (p) =>
      p
        .getByRole("button", { name: /New session/ })
        .last()
        .waitFor(),
    data: { past, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  },
  {
    board: "F-Empty-PRs",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByText(/^No pull request waits on you/).waitFor(),
    data: {
      past,
      sessions: quiet,
      waiting: [],
      inbox: { state: "synced", at: new Date(now - 60_000).toISOString(), pulls: [], failures: [], error: null },
      diffs: [],
    },
  },
  {
    board: "F-Empty-PRs-out",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByRole("button", { name: /^Open Settings/ }).waitFor(),
    data: { past, sessions: quiet, waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  },
  {
    board: "F-Empty-Review",
    keys: ["Meta+1", "Meta+Shift+r"],
    open: (p) => p.getByText(/^No changes in this scope/).waitFor(),
    data: { past, sessions: quiet, waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  },
  {
    board: "F-Failed",
    keys: [],
    open: failHistory,
    data: { past, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  },
  {
    board: "F-Failed-open",
    keys: [],
    open: async (p) => {
      await failHistory(p);
      await p.getByRole("button", { name: "What went wrong" }).click();
      await p.getByText(/It is in MoonVane's log/).waitFor();
    },
    data: { past, sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  },
  {
    board: "V-History",
    keys: ["Meta+h"],
    open: (p) => p.getByText("Regenerate the docs screenshots for the new theme.").waitFor(),
    data: {
      past: historyPast,
      sessions,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      preview: {
        first: "Regenerate the docs **screenshots** for the new theme.",
        recent: [{ role: "assistant", text: "Regenerated every image in `docs/images` with the Mocka theme." }],
      },
    },
  },
  {
    board: "I-History",
    keys: ["Meta+h"],
    open: async (p) => {
      await p.getByText(/^Plans/).click();
      // The board previews the handoff from phase 2 to 3.
      await p.getByRole("button", { name: /Handoff 2 → 3/ }).click();
      await p.getByText("Next: phase 3").waitFor();
    },
    data: {
      past: [...planPast, ...historyPast],
      sessions: phaseSessions,
      waiting: [],
      inbox: { state: "signed-out" },
      diffs: [],
      pastPlans: [pastPlan],
    },
  },
  {
    board: "V-Keys",
    // The board draws the sheet over the Account header session; Esc first leaves its message box.
    keys: ["Meta+3", "Escape", "?"],
    open: (p) => p.getByRole("dialog", { name: "Keyboard shortcuts" }).waitFor(),
    data: { past, sessions, waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  },
];
writesBesideBoards(BOARDS);

writesBesideMochaBoards([
  {
    board: "G-Needs",
    keys: ["Meta+0"],
    open: (p) => p.getByRole("heading", { name: "Needs you" }).waitFor(),
    data: {
      past,
      sessions,
      waiting: [
        {
          sessionId: "2",
          since: now - 4 * 60_000,
          card: {
            kind: "surface",
            id: "s1",
            title: "Why the retry fails",
            slot: "stage",
            asker: "Subagent · Explore payments",
            confidence: "low",
            recommended: null,
            choices: [],
            multi: false,
            openedAt: now - 4 * 60_000,
          },
        },
        {
          sessionId: "3",
          since: now - 11 * 60_000,
          card: {
            kind: "surface",
            id: "s2",
            title: "Account header",
            slot: "stage",
            asker: "Main",
            confidence: "medium",
            recommended: null,
            choices: [],
            multi: false,
            openedAt: now - 11 * 60_000,
          },
        },
        {
          sessionId: "1",
          since: now - 2 * 60_000,
          card: {
            kind: "question",
            id: "q1",
            questions: [
              {
                question: "Which session list layout should we use?",
                header: "Layout",
                multiSelect: false,
                options: [
                  { label: "Grouped", description: "Group waiting sessions at top", preview: "Grouped" },
                  { label: "Flat", description: "Sort all sessions by recent", preview: "Flat" },
                ],
              },
            ],
          },
        },
      ],
      inbox: { state: "signed-out" },
      diffs: [],
    },
  },
]);
