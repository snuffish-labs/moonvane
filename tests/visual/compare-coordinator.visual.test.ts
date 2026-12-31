import type { Page } from "playwright-core";
import type { BridgeData } from "../../src/renderer/example/bridge.js";
import {
  allFourDone,
  allFourLanded,
  allFourPushed,
  asksWhichFirst,
  asksWithItsReport,
  backAfterQuit,
  beforeCoordinator,
  briefedSessions,
  COORDINATE_GOAL,
  clockAt,
  coordinatorStopped,
  decidedAlone,
  decidedQuietly,
  doneAgain,
  draftOf,
  endDate,
  folderGone,
  foldersBack,
  itsNotes,
  itsRules,
  oneLeftOut,
  openedAgain,
  passesOn,
  proposesPictures,
  proposesPlan,
  proposesSessions,
  runsPlan,
  sessionAsks,
  sessionReports,
  sessionReportsAtLength,
  sessionStopped,
  stillRunning,
  stuckOnYou,
  takenBack,
  takingBack,
  toldUnderWord,
  twoOpened,
  twoRepositories,
  twoUncommitted,
  windowFull,
  withCoordinator,
} from "../../src/renderer/example/coordinator-data.js";
import { pull } from "../../src/renderer/example/pull-review-data.js";
import { type Board, builtWindow, writesBesideBoards } from "./compare-boards.js";
import { everyModel, inboxOf, modelMenu, modeMenu, whereMenu } from "./compare-data.js";

/** A coordinator and the sessions it starts beside their boards, part of `npm run compare`. */
builtWindow(4176);

/** Home on shop-web, with the CO boards' goal written and Coordinate picked. */
/** The draft Landing opened from #4215's branch, as the next sync has it. */
const exportDraft = pull({
  ...{ ...draftOf(2).key, title: "#4215 Report export", group: "yours", draft: true, reviewers: [], toWorkThrough: 0 },
  ...{ source: "lanes/4215-report-export", target: "main", conflicts: false },
  checks: { build: "passed", policies: { passed: 0, required: 0 }, list: [] },
});

const coordinateOnHome = async (p: Page) => {
  // Home opens in the folder of the session shown last, shop-api.
  await p.keyboard.press("Meta+o");
  await p.getByRole("menuitemcheckbox", { name: /^shop-web/ }).click();
  await p.getByRole("textbox", { name: "Message Claude" }).fill(COORDINATE_GOAL);
  await whereMenu(p);
  await p.keyboard.press("2");
  await p.getByRole("button", { name: "Where it runs: Coordinate" }).waitFor();
  await p.mouse.move(0, 0);
  await p.getByRole("button", { name: /^Continue / }).waitFor();
};

/** The coordinator at work, with every model Claude Code lists to pick from. */
function withEveryModel(): BridgeData {
  const data = briefedSessions();
  const said = Object.entries(data.said ?? {}).map(([id, says]) => [
    id,
    says.map((m) => {
      const { settings } = m as { settings?: object };
      return settings ? { ...(m as object), settings: { ...settings, models: everyModel } } : m;
    }),
  ]);
  return { ...data, said: Object.fromEntries(said) };
}

/** #4211's question comes in at 09:30, a quarter of an hour after the window opened, and two minutes go by. */
async function askedByDateFilter(p: Page) {
  await p.getByText("3 sessions · 3 working").first().waitFor();
  await p.clock.fastForward("15:02");
  await p.evaluate((card) => {
    (window as unknown as { say: (msg: unknown, id: string) => void }).say({ type: "card", card }, "3");
  }, endDate);
  await p.getByText("1 needs you · 2 working").first().waitFor();
  await p.clock.fastForward("02:00");
}

/** Opens #4211 Date filter, 17 minutes into its brief. */
async function openDateFilter(p: Page) {
  // A coordinator's sessions have no number of their own: the row under the coordinator's opens it.
  await p
    .locator(".kd-sidebar")
    .getByRole("button", { name: /^#4211 Date filter/ })
    .click();
  await p.mouse.move(0, 0);
  await p.getByRole("heading", { name: "Coordinator · brief" }).waitFor();
  // A row counts from when the window saw its session start, so the clock moves on rather than the data back.
  await p.clock.fastForward("17:02");
  await p.getByText("Working · 17m").first().waitFor();
}

/** ⌘⌫ on that session. */
async function archiveDateFilter(p: Page) {
  await openDateFilter(p);
  await p.keyboard.press("Meta+Backspace");
  await p.getByText("Claude is working on this.").waitFor();
}

/** Its files so far aren't committed. */
function dateFilterAtWork(): BridgeData {
  const data = briefedSessions();
  const left = { activeAt: clockAt(8, 41), workLeft: { files: 3, commits: 0 } };
  return { ...data, sessions: data.sessions.map((s) => (s.link === "9f2c41d7" ? { ...s, ...left } : s)) };
}

/** The same, with a conversation that a terminal can go on with. */
function dateFilterToTerminal(): BridgeData {
  const data = dateFilterAtWork();
  const id = data.sessions.find((s) => s.link === "9f2c41d7")?.id ?? "";
  const context = { cwd: "/Users/me/code/shop-web", sessionId: "9f2c41d7-3b1e-4c55-9d20-6a7be1c0f4d2", forkOf: null };
  return { ...data, said: { ...data.said, [id]: [...(data.said?.[id] ?? []), { type: "context", context }] } };
}

/** #4211 works for 6 minutes and #4215 for 2, on the boards that show what the coordinator decided. */
async function twoWork(p: Page): Promise<void> {
  await p.getByText("3 sessions · 1 working · 1 done").first().waitFor();
  await p.clock.fastForward("04:00");
  await p.evaluate(() => {
    (window as unknown as { say: (msg: unknown, id: string) => void }).say({ type: "busy", busy: true }, "4");
  });
  await p.getByText("Working · now").first().waitFor();
  await p.clock.fastForward("02:00");
  await p.getByText("Working · 6m").first().waitFor();
}

/** A minute after #4215 asked in its chat, with #4211 at work for 6. */
async function askedYou(p: Page): Promise<void> {
  await p.getByText("1 needs you · 1 working · 1 done").first().waitFor();
  await p.clock.fastForward("06:02");
  await p.getByText("Working · 6m").first().waitFor();
  await p.getByText("Asked you · 1m").first().waitFor();
}

/** #4215's own chat, at the end of its last answer. */
async function itsReport(p: Page): Promise<void> {
  await p
    .locator(".kd-sidebar")
    .getByRole("button", { name: /^#4215 Report export/ })
    .click();
  await p.mouse.move(0, 0);
  await p.getByText("Report · to the coordinator").waitFor();
}

const BOARDS: Board[] = [
  {
    board: "CO-new",
    keys: ["Meta+n"],
    open: coordinateOnHome,
    data: beforeCoordinator,
  },
  {
    board: "CO-where",
    keys: ["Meta+n"],
    open: async (p) => {
      await coordinateOnHome(p);
      await whereMenu(p);
      await p.getByRole("menu", { name: "Where it runs" }).waitFor();
    },
    data: beforeCoordinator,
  },
  {
    board: "CO-pick",
    keys: ["Meta+n"],
    open: async (p) => {
      await coordinateOnHome(p);
      await modeMenu(p);
      await p.keyboard.press("3");
      await modelMenu(p);
      await p.keyboard.press("1");
      await p.getByText(/^The coordinator of shop-web takes this/).waitFor();
    },
    data: withCoordinator(),
  },
  {
    board: "CO-proposes",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Start 3 sessions" }).waitFor();
      await p.getByText("on Opus 5.5 · high").waitFor();
    },
    data: proposesSessions(),
  },
  {
    board: "CO-proposes-plan",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("5 phases: 1 Map the report list").waitFor();
      await p.getByText("on Opus 5.5 · high").waitFor();
    },
    data: proposesPlan(),
  },
  {
    board: "CO-phases-edit",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("on Opus 5.5 · high").waitFor();
      await p.keyboard.press("e");
      await p.getByRole("textbox", { name: "Phase 1 of #4215 Report export" }).focus();
    },
    data: proposesPlan(),
  },
  {
    board: "CO-pictures",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Start 3 sessions" }).waitFor();
      await p.getByText("on Opus 5.5 · high").waitFor();
      await p.getByRole("button", { name: "Leave out image 1 for #4211 Date filter" }).waitFor();
    },
    data: proposesPictures(),
  },
  {
    board: "CO-working",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("3 sessions · 3 working").first().waitFor();
      await p.clock.fastForward("17:02");
      await p.getByText("Working · 17m").first().waitFor();
      await p.getByText("since 08:58, until something happens").waitFor();
    },
    data: briefedSessions(),
  },
  {
    board: "CO-plan",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("3 sessions · 3 working").first().waitFor();
      await p.clock.fastForward("17:02");
      await p.getByText("Phase 3/5 · Working · 17m").first().waitFor();
      await p.getByText("since 08:58, until something happens").waitFor();
    },
    data: runsPlan(),
  },
  {
    board: "CO-two",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("main · GitHub · 1 worktree").waitFor();
      await p.clock.fastForward("17:02");
      await p.getByText("Working · 17m").first().waitFor();
      await p.getByText("since 08:58, until something happens").waitFor();
    },
    data: twoRepositories(),
  },
  {
    board: "CO-card",
    keys: ["Meta+1"],
    open: async (p) => {
      await askedByDateFilter(p);
      await p.getByText("2 min, on #4211's card").waitFor();
    },
    data: sessionAsks(),
  },
  {
    board: "CO-needs-card",
    keys: ["Meta+1"],
    open: async (p) => {
      await askedByDateFilter(p);
      await p.getByRole("button", { name: "Answer in Needs you" }).click();
      await p.mouse.move(0, 0);
      await p.getByRole("heading", { name: /^Your sessions/ }).waitFor();
    },
    data: sessionAsks(),
  },
  {
    board: "CO-menu",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: /Model, effort and mode/ }).click();
      await p.getByRole("button", { name: /^Older models/ }).waitFor();
    },
    data: withEveryModel(),
  },
  {
    board: "CO-session",
    keys: [],
    open: openDateFilter,
    data: briefedSessions(),
  },
  {
    board: "CO-still-runs",
    keys: [],
    open: async (p) => {
      const row = (name: RegExp) => p.locator(".kd-sidebar").getByRole("button", { name });
      await row(/^#4211 Date filter/).click();
      await p.mouse.move(0, 0);
      await p.getByText("Run the full tests, 4 min").waitFor();
      await row(/^#4215 Report export.*Idle · server runs/).waitFor();
    },
    data: stillRunning(),
  },
  {
    board: "CO-archive-asks",
    keys: [],
    open: async (p) => {
      await archiveDateFilter(p);
      await p.getByText("Its turn has run for 17 min").waitFor();
    },
    data: dateFilterAtWork(),
  },
  {
    board: "CO-archive-later",
    keys: [],
    open: async (p) => {
      await archiveDateFilter(p);
      await p.getByRole("button", { name: "Archive when its turn ends" }).click();
      await p.mouse.move(0, 0);
      await p.getByText("Archived when this turn ends.").waitFor();
    },
    data: dateFilterAtWork(),
  },
  {
    board: "CO-cli-asks",
    keys: [],
    open: async (p) => {
      await openDateFilter(p);
      await p.keyboard.press("Meta+Shift+e");
      await p.getByText("Go on in a terminal anyway?").waitFor();
    },
    data: dateFilterToTerminal(),
  },
  {
    board: "CO-cli-later",
    keys: [],
    open: async (p) => {
      await openDateFilter(p);
      await p.keyboard.press("Meta+Shift+e");
      await p.getByRole("button", { name: "Copy it when its turn ends" }).click();
      await p.mouse.move(0, 0);
      await p.getByText("Goes to a terminal when this turn ends.").waitFor();
    },
    data: dateFilterToTerminal(),
  },
  {
    board: "CO-stopped",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("Stopped · 3 sessions keep running").first().waitFor();
      await p.clock.fastForward("02:00");
      await p.evaluate(() => {
        (window as unknown as { say: (msg: unknown, id: string) => void }).say({ type: "busy", busy: true }, "4");
      });
      await p.getByText("Working · now").first().waitFor();
      await p.clock.fastForward("04:00");
      await p.getByText("Working · 6m").first().waitFor();
    },
    data: coordinatorStopped(),
  },
  {
    board: "CO-conflict",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("2 would conflict · asks you").first().waitFor();
      await p.clock.fastForward("02:00");
      await p.evaluate(() => {
        (window as unknown as { say: (msg: unknown, id: string) => void }).say({ type: "busy", busy: true }, "4");
      });
      await p.getByText("Working · now").first().waitFor();
      await p.clock.fastForward("04:02");
      await p.getByText("Working · 6m").first().waitFor();
      await p.getByText("The coordinator has a question").waitFor();
    },
    data: asksWhichFirst(),
  },
  {
    board: "CO-session-stopped",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("no rule lets me restart a session").waitFor();
      await p.getByText("1 stopped · 2 done").first().waitFor();
      // A turn shorter than the chat stands whole at the log's end, with its buttons.
      await p.waitForFunction(() => {
        const log = document.querySelector(".kd-chat");
        return log && log.scrollTop > 0 && log.scrollTop + log.clientHeight > log.scrollHeight - 1;
      });
    },
    data: sessionStopped(),
  },
  {
    board: "CO-needs-quiet",
    keys: [],
    open: async (p) => {
      const working = (id: string) =>
        p.evaluate((session) => {
          (window as unknown as { say: (msg: unknown, id: string) => void }).say({ type: "busy", busy: true }, session);
        }, id);
      await p.getByText("3 sessions · 1 done").first().waitFor();
      await working("3");
      await p.getByText("3 sessions · 1 working · 1 done").first().waitFor();
      await p.clock.fastForward("04:00");
      await working("4");
      await p.getByText("3 sessions · 2 working · 1 done").first().waitFor();
      await p.clock.fastForward("02:02");
      await p.getByText("Working · 6m").first().waitFor();
      // With the mouse, so nothing in the view has a focus ring.
      await p.getByRole("button", { name: /^Needs you/ }).click();
      await p.mouse.move(0, 0);
      await p.getByText("the last one at 11:05").waitFor();
    },
    data: decidedQuietly(),
  },
  {
    board: "CO-folder-gone",
    keys: [],
    open: async (p) => {
      await p
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^#4215 Report export/ })
        .click();
      await p.mouse.move(0, 0);
      await p.getByRole("button", { name: "Make the folder again" }).waitFor();
    },
    data: folderGone(),
  },
  {
    board: "CO-folders-back",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("Its folder was made again · 14 turns").waitFor();
      await p.getByText("all three sessions are back").waitFor();
      // The turn stands whole at the log's end.
      await p.waitForFunction(() => {
        const log = document.querySelector(".kd-chat");
        return log && log.scrollTop > 0 && log.scrollTop + log.clientHeight > log.scrollHeight - 1;
      });
    },
    data: foldersBack(),
  },
  {
    board: "CO-session-ended",
    keys: [],
    open: async (p) => {
      await p
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^#4215 Report export/ })
        .click();
      await p.mouse.move(0, 0);
      await p.getByRole("heading", { name: "The session's process ended." }).waitFor();
    },
    data: sessionStopped(),
  },
  {
    board: "CO-decided",
    keys: ["Meta+1"],
    open: async (p) => {
      await twoWork(p);
      await p.getByRole("heading", { name: "Decided without you · 2" }).waitFor();
    },
    data: decidedAlone(),
  },
  {
    board: "CO-taken-back",
    keys: ["Meta+1"],
    open: async (p) => {
      await twoWork(p);
      await p.getByRole("button", { name: "Open #4220" }).waitFor();
    },
    data: takenBack(),
  },
  {
    board: "CO-opened-again",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "Told under your word · 1" }).waitFor();
      await p.clock.fastForward("04:00");
      await p.evaluate(() => {
        const { say } = window as unknown as { say: (msg: unknown, id: string) => void };
        for (const id of ["4", "5"]) say({ type: "busy", busy: true }, id);
      });
      await p.getByText("3 sessions · 3 working").first().waitFor();
      await p.clock.fastForward("02:00");
      await p.getByText("Working · 6m").first().waitFor();
    },
    data: openedAgain(),
  },
  {
    board: "CO-taking-back",
    keys: ["Meta+1"],
    open: async (p) => {
      await twoWork(p);
      await p
        .getByRole("listitem")
        .filter({ hasText: "Told #4215" })
        .getByRole("button", { name: "Take back" })
        .click();
      await p.mouse.move(0, 0);
      await p.getByRole("button", { name: "Stop it now" }).waitFor();
    },
    data: takingBack(),
  },
  {
    board: "CO-rules",
    keys: ["Meta+1"],
    open: async (p) => {
      await twoWork(p);
      await p.getByRole("tab", { name: "Rules" }).click();
      await p.mouse.move(0, 0);
      await p.getByRole("heading", { name: "Rules" }).waitFor();
    },
    data: itsRules(),
  },
  {
    board: "CO-limit",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Raise for today" }).waitFor();
      await p.clock.fastForward("20:02");
      await p.getByText("Working · 20m").first().waitFor();
    },
    data: windowFull(false),
  },
  {
    board: "CO-done-again",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "Both committed what was left and are done again." }).waitFor();
      await p.clock.fastForward("19:00");
      await p.evaluate(() => {
        (window as unknown as { say: (msg: unknown, id: string) => void }).say({ type: "busy", busy: true }, "6");
      });
      await p.getByText("4 sessions · 2 working · 2 done").first().waitFor();
      await p.clock.fastForward("01:02");
      await p.getByText("Working · 20m").first().waitFor();
    },
    data: doneAgain(),
  },
  {
    board: "CO-limit-raised",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByText("Raised for today.").waitFor();
      await p.clock.fastForward("20:02");
      await p.evaluate(() => {
        (window as unknown as { say: (msg: unknown, id: string) => void }).say({ type: "busy", busy: true }, "6");
      });
      await p.getByText("4 sessions · 2 working · 2 done").first().waitFor();
      await p.getByText("Working · 20m").first().waitFor();
    },
    data: windowFull(true),
  },
  {
    board: "CO-back",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("heading", { name: "Decided without you · 2" }).waitFor();
      await p.getByText("4 sessions · 2 working · 2 done").first().waitFor();
    },
    data: backAfterQuit(),
  },
  {
    board: "CO-done",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Open Landing" }).waitFor();
    },
    data: allFourDone(),
  },
  {
    board: "CO-landing",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("button", { name: "Open Landing" }).click();
      await p.mouse.move(0, 0);
      await p.getByText("built on 2, so it goes after it").waitFor();
    },
    data: allFourDone(),
  },
  {
    board: "CO-left-out",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("tab", { name: "Landing" }).click();
      await p.mouse.move(0, 0);
      await p.getByText("built on 2, which stays here").waitFor();
    },
    data: oneLeftOut(),
  },
  {
    board: "CO-uncommitted",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("tab", { name: "Landing" }).click();
      await p.mouse.move(0, 0);
      await p.getByRole("button", { name: "Push the 2 ready" }).waitFor();
    },
    data: twoUncommitted(),
  },
  {
    board: "CO-landed",
    keys: ["Meta+1"],
    open: async (p) => {
      await p.getByRole("tab", { name: "Landing" }).click();
      await p.mouse.move(0, 0);
      await p.getByText("built on 2, so it goes after it").waitFor();
    },
    data: allFourLanded(),
  },
  ...[
    { board: "CO-done-pushed", says: "You open their pull requests on Landing.", data: allFourPushed() },
    { board: "CO-done-opened", says: "4 pull requests open", data: allFourLanded() },
    { board: "CO-done-failed", says: "You open the 2 left on Landing.", data: twoOpened() },
  ].map(({ says, ...one }) => ({
    ...one,
    keys: ["Meta+1"],
    open: (p: Page) => p.getByText(says, { exact: true }).waitFor(),
  })),
  ...[
    { board: "CO-out", button: "Open Landing", data: allFourDone() },
    { board: "CO-out-pushed", button: "Open Landing", data: allFourPushed() },
    { board: "CO-out-opened", button: "Go to PR", data: { ...allFourLanded(), inbox: inboxOf([exportDraft]) } },
    { board: "CO-out-failed", button: "Open Landing", data: twoOpened() },
  ].map(({ button, ...one }) => ({
    ...one,
    keys: ["Meta+1"],
    open: async (p: Page) => {
      await p
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^#4215 Report export/ })
        .click();
      await p.mouse.move(0, 0);
      await p.locator(".kd-plan-strip").getByRole("button", { name: button }).waitFor();
    },
  })),
  ...[
    { board: "CO-pushed", data: allFourPushed() },
    { board: "CO-landing-failed", data: twoOpened() },
  ].map((one) => ({
    ...one,
    keys: ["Meta+1"],
    open: async (p: Page) => {
      await p.getByRole("tab", { name: "Landing" }).click();
      await p.mouse.move(0, 0);
      await p.getByText("built on 2, so it goes after it").waitFor();
    },
  })),
  {
    board: "CO-notes",
    keys: ["Meta+1"],
    open: async (p) => {
      await twoWork(p);
      await p.getByRole("tab", { name: "Notes" }).click();
      await p.mouse.move(0, 0);
      await p.getByRole("heading", { name: "Notes", exact: true }).waitFor();
    },
    data: itsNotes(),
  },
  {
    board: "CO-passes-on",
    keys: ["Meta+1"],
    open: async (p) => {
      await askedYou(p);
      await p.getByText("1 min, on #4215's question").waitFor();
    },
    data: passesOn(),
  },
  {
    board: "CO-rule-draft",
    keys: ["Meta+1"],
    open: async (p) => {
      await askedYou(p);
      await p.getByRole("button", { name: "Make it a rule" }).click();
      await p.mouse.move(0, 0);
      await p.getByText("draft, from #4215's question at 12:40").waitFor();
    },
    data: passesOn(),
  },
  {
    board: "CO-needs-asked",
    keys: [],
    open: async (p) => {
      await askedYou(p);
      await p.getByRole("button", { name: /^Needs you/ }).click();
      await p.mouse.move(0, 0);
      await p.getByText("passed on by the coordinator").first().waitFor();
    },
    data: passesOn(),
  },
  {
    board: "CO-needs-stuck",
    keys: [],
    open: async (p) => {
      await askedYou(p);
      await p.getByRole("button", { name: /^Needs you/ }).click();
      await p.mouse.move(0, 0);
      await p.getByRole("heading", { name: "The PDF library is not in the project. Should I add it?" }).waitFor();
    },
    data: stuckOnYou(),
  },
  {
    board: "CO-session-taken-back",
    keys: [],
    open: async (p) => {
      await twoWork(p);
      await p
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^#4220 Dependency upgrade/ })
        .click();
      await p.mouse.move(0, 0);
      await p.getByRole("heading", { name: "Coordinator · taken back at 12:12" }).waitFor();
    },
    data: takenBack(),
  },
  {
    board: "CO-session-asked",
    keys: [],
    open: async (p) => {
      await p
        .locator(".kd-sidebar")
        .getByRole("button", { name: /^#4215 Report export/ })
        .click();
      // What the board has in the message box.
      await p.getByRole("textbox", { name: "Message Claude" }).fill("Yes, add it. Pin the version.");
      await p.keyboard.press("Escape");
      await p.mouse.move(0, 0);
      await p.getByText("Your word: “#4211 goes first if two collide”").waitFor();
      await askedYou(p);
      await p.getByText("1 min ago, over the message box").waitFor();
    },
    data: toldUnderWord(),
  },
  {
    board: "CO-session-asks",
    keys: [],
    open: async (p) => {
      await itsReport(p);
      await askedYou(p);
      await p.getByRole("button", { name: "Yes, change both" }).waitFor();
    },
    data: asksWithItsReport(),
  },
  { board: "CO-session-done", keys: [], open: itsReport, data: sessionReports() },
  { board: "CO-session-report", keys: [], open: itsReport, data: sessionReportsAtLength() },
];
writesBesideBoards(BOARDS);
