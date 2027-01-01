import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Inbox, InboxPull } from "@moonvane/azure-devops/protocol";
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { foundWork, myWork, sprint51 } from "../../src/renderer/example/devops-data.js";
import { CAN_GET_ONE, issuePage, SUB_ISSUES } from "../../src/renderer/example/issue-page.js";
import { commented, pushed } from "../../src/renderer/example/needs-you-data.js";
import { FAILED_JOBS, FAILED_LOG, pipelineRuns, withOldRuns } from "../../src/renderer/example/pipelines-data.js";
import {
  fourPulls,
  missingList,
  orderDiffs,
  pullList,
  readingList,
  readingSecondList,
} from "../../src/renderer/example/pull-list-data.js";
import { discussions, THREADS } from "../../src/renderer/example/thread-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { byNext } from "../../src/renderer/pulls/next.js";
import { type Board, boards, browser, builtWindow, out, url, writesBesideBoards } from "./compare-boards.js";
import { inboxOf, now, past, sessions } from "./compare-data.js";
import { azurePulls, gitHubRead, mergingOnGitHub, yoursOnGitHub } from "./github-data.js";
import { brokenLabels } from "./labels.js";
import { issuesOfAtlas, needsInPlaces, pagesOf, pastInPlaces, threadsInPlaces } from "./place-data.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** The list of pull requests, and what GitHub adds to it, Work and Needs you, beside their boards, part of `npm run compare`. */
builtWindow(4472);

const listData: BridgeData = {
  past,
  sessions,
  waiting: [],
  inbox: { state: "synced", at: new Date(now - 60_000).toISOString(), pulls: pullList(now), failures: [], error: null },
  diffs: [],
  pullDiffs: orderDiffs,
};

/** Both places in one list. */
const bothData: BridgeData = {
  ...listData,
  inbox: {
    state: "synced",
    at: new Date(now - 60_000).toISOString(),
    pulls: azurePulls(now),
    failures: [],
    error: null,
  },
  gitHub: gitHubRead(now),
};

/** Your work in both places: the board leaves out some of the DevOps boards' items. */
const mine = myWork(now);

const waits = discussions(THREADS.slice(0, 1));

const bothWork: BridgeData = {
  ...bothData,
  work: { ...mine, items: mine.items.filter((i) => [9012, 9106, 9108, 9170].includes(i.id)) },
  discussions: waits,
  sprint: sprint51(now),
  items: { 187: issuePage(now) },
};

/** Your work, discussions and the open items in a project and two repositories. */
const inPlaces: BridgeData = {
  ...bothWork,
  past: [],
  sessions: [],
  // One project has the work items and the repositories.
  ...(bothData.inbox.state === "synced" && {
    inbox: {
      ...bothData.inbox,
      pulls: bothData.inbox.pulls.map((p) =>
        p.host === "github" ? p : { ...p, organization: "shop", project: "Payments" },
      ),
    },
  }),
  discussions: discussions(threadsInPlaces(now)),
  found: foundWork(now),
  foundIssues: { items: issuesOfAtlas(now), total: 38, old: 6, next: null, missing: [] },
  items: { ...pagesOf(threadsInPlaces(now)), ...pagesOf(issuesOfAtlas(now)), ...bothWork.items },
};

const { talks, ...asked } = needsInPlaces(now);
const pickAtlas = async (p: Page) => {
  await p.keyboard.press("Shift+F");
  await p.getByRole("menuitemradio", { name: "atlas" }).click();
};

/** What waits in both places: a review's push, and comments on a pull request of yours in each. */
const [myPull] = azurePulls(now).filter((p) => p.group === "yours");

const refunds = { ...(myPull as InboxPull), id: 1507, title: "Show why a refund failed", repository: "shop-api" };

const { organization: shop, repositoryId: shopApi } = refunds;

const [review] = pushed;

const needsBoth: BridgeData = {
  ...bothWork,
  ...(bothData.inbox.state === "synced" && {
    inbox: { ...bothData.inbox, pulls: [...bothData.inbox.pulls, refunds] },
  }),
  sessions: review
    ? [
        {
          ...review,
          pull: {
            ...{ organization: shop, repositoryId: shopApi, repository: "shop-api", id: 1482 },
            ...{ title: "Retry failed card payments", source: "retry-cards" },
          },
        },
      ]
    : [],
  comments: [
    ...commented.map((c) => ({ ...c, organization: shop, repositoryId: shopApi })),
    {
      ...{ organization: "example-labs", repositoryId: "501", pull: 217, thread: 8, comment: 1, author: "Tove N." },
      ...{ title: "Search: find a place by its coordinates", path: "src/search/parse-place.ts", line: 31 },
      text: "Does this take a comma as the decimal sign? People here write 59,33 when they copy a place.",
      published: new Date(now - 8 * 60_000).toISOString(),
    },
  ],
};

/** The list as each state of the sync leaves it (the canvas' page "Waiting, empty and broken"). */
const twoHoursAgo = new Date(now - 2 * 60 * 60_000).toISOString();

const unavailable = "503, service unavailable";

const yesterday = new Date(new Date(now - 24 * 60 * 60_000).setHours(17, 42)).toISOString();

const syncStates: Record<string, Inbox> = {
  "PL-four": inboxOf(fourPulls(now)),
  "PL-starting": inboxOf(pullList(now), { at: yesterday, kept: true }),
  "PL-first": {
    state: "syncing",
    progress: { organizations: ["contoso"], found: 22, all: true, read: 14, claudeReads: true },
  },
  "PL-done": inboxOf(
    byNext(pullList(now), now)
      .filter((e) => ["others", "deps", "drafts"].includes(e.group))
      .map((e) => e.pull),
  ),
  "PL-empty": inboxOf([]),
  "PL-offline": inboxOf(pullList(now), { at: twoHoursAgo, error: "MoonVane can't reach Azure DevOps", offline: true }),
  "PL-expired": inboxOf(pullList(now), {
    at: twoHoursAgo,
    error: "Azure DevOps refused the sign-in",
    signInRefused: true,
  }),
  "PL-error": inboxOf(pullList(now), {
    failures: [{ organization: "contoso-legacy", error: unavailable, partial: false }],
  }),
  "PL-failed": { state: "failed", error: unavailable },
  "PL-out": { state: "signed-out" },
};

async function find(p: Page, text: string) {
  await p.getByRole("button", { name: "Order history: load more orders as you scroll" }).waitFor();
  await p.keyboard.press("/");
  await p.keyboard.type(text);
}

/** Opens the reader's own pull request that conflicts, as the PL-own boards draw it. */
const openOwn = (p: Page) =>
  p.getByRole("button", { name: "Checkout: keep the cart when the session expires" }).click();

const BOARDS: Board[] = [
  {
    board: "PL-list",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByRole("heading", { name: /^Review Mikael/ }).waitFor(),
    data: listData,
  },
  {
    board: "GH-pulls",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByRole("button", { name: /^Tiles: keep/ }).click(),
    data: bothData,
  },
  {
    board: "BF-arrows",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByRole("button", { name: /^Tiles: keep/ }).click(),
    data: bothData,
  },
  {
    board: "GH-one-repository",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await pickAtlas(p);
      await p.getByRole("button", { name: /^Tiles: keep/ }).click();
    },
    data: bothData,
  },
  {
    board: "GH-work",
    keys: ["Meta+Shift+d"],
    open: async (p) => {
      await p.getByRole("button", { name: "Paste coordinates into search" }).click();
      await p.getByText("in any common format").waitFor();
    },
    data: bothWork,
  },
  {
    board: "PI-runs",
    keys: ["Meta+Shift+d"],
    open: async (p) => {
      await p.getByRole("tab", { name: "Pipelines" }).click();
      await p.getByRole("button", { name: "Show VAT on every line" }).click();
      await p.getByText("shows VAT per line").waitFor();
    },
    data: {
      ...bothWork,
      pipelines: { runs: withOldRuns(now), jobs: { 3127: FAILED_JOBS }, log: FAILED_LOG },
    },
  },
  {
    board: "PI-log",
    keys: ["Meta+Shift+d"],
    open: async (p) => {
      await p.setViewportSize({ width: 1920, height: 1080 });
      await p.getByRole("tab", { name: "Pipelines" }).click();
      await p.getByRole("button", { name: "Show VAT on every line" }).click();
      await p.keyboard.press("Enter");
      await p.getByText("shows VAT per line").waitFor();
      // Off the job that comes to stand under it.
      await p.mouse.move(0, 0);
    },
    data: {
      ...bothWork,
      pipelines: { runs: pipelineRuns(now), jobs: { 3127: FAILED_JOBS }, log: FAILED_LOG },
    },
  },
  {
    board: "PI-short",
    keys: ["Meta+Shift+d"],
    open: async (p) => {
      // Work takes the focus as it loads, which would close the list.
      await p.getByRole("tab", { name: /^Pipelines/ }).waitFor();
      await p.keyboard.press("Shift+I");
      await p.getByRole("button", { name: /^Turn the compass with the map/ }).waitFor();
      // To the one the board has picked.
      for (const _ of [1, 2, 3]) await p.keyboard.press("j");
    },
    data: { ...bothWork, pipelines: { runs: pipelineRuns(now), jobs: {} } },
  },
  {
    board: "PW-switch",
    keys: ["Meta+Shift+d"],
    open: async (p) => {
      await p.getByRole("tab", { name: /^Threads/ }).click();
      await p.getByRole("button", { name: /^Draft with Claude/ }).waitFor();
      await p.keyboard.press("Shift+F");
      await p.getByRole("menu", { name: "Show" }).waitFor();
    },
    data: inPlaces,
  },
  {
    board: "PW-one-place",
    keys: ["Meta+Shift+d", "Shift+F"],
    open: async (p) => {
      await p.getByRole("menuitemradio", { name: "atlas" }).click();
      await p.getByRole("tab", { name: "All items" }).click();
      await p.getByRole("heading", { name: "Scale bar shows miles after a restart" }).waitFor();
      await p.getByText("No description.").waitFor();
    },
    data: inPlaces,
  },
  {
    board: "PW-needs-you",
    keys: ["Meta+0"],
    open: async (p) => {
      await pickAtlas(p);
      await p.getByText("4 more wait in other places").waitFor();
    },
    data: withEntries({ ...inPlaces, ...asked, discussions: discussions(talks) }),
  },
  {
    board: "PW-history",
    keys: ["Meta+h"],
    open: async (p) => {
      await p.getByRole("radio", { name: "Sessions · 7" }).waitFor({ state: "attached" });
      await pickAtlas(p);
      await p.getByText("Sessions · 5").click();
      await p.getByText("Let people paste").waitFor();
    },
    data: { ...inPlaces, sessions: asked.sessions, discussions: discussions([]), ...pastInPlaces(now) },
  },
  {
    board: "GH-sub-issues",
    keys: ["Meta+Shift+d"],
    open: async (p) => {
      await p.getByRole("button", { name: "Paste coordinates into search" }).dblclick();
      await p.getByRole("button", { name: "Add sub-issues" }).click();
      const third = p.getByRole("checkbox", { name: "Make “Keep pasted places in the recent list”" });
      await third.uncheck();
      await p.getByRole("combobox", { name: "Who gets “Take a comma as the decimal sign”" }).selectOption("You");
    },
    data: { ...bothWork, split: SUB_ISSUES, teammates: CAN_GET_ONE },
  },
  {
    board: "GH-needs-you",
    keys: ["Meta+0"],
    open: (p) => p.getByRole("heading", { name: /^Retry declined card payments/ }).waitFor(),
    data: withEntries(needsBoth),
  },
  ...([false, true] as const).map((hasQueue) => ({
    board: hasQueue ? "GH-queue" : "GH-merge",
    keys: ["Meta+Shift+p"],
    open: async (p: Page) => {
      await p.getByRole("button", { name: /^Tiles: load the next ring/ }).click();
      await p.getByRole("button", { name: /^Merge…/ }).click();
      if (!hasQueue) await p.getByRole("button", { name: "Ways to merge" }).click();
    },
    data: { ...bothData, sessions: [], gitHub: mergingOnGitHub(now, hasQueue) },
  })),
  {
    board: "GH-no-write",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: /waiting for others$/ }).click();
      await p.getByRole("button", { name: /^Tiles: load the next ring/ }).click();
      await p.getByRole("button", { name: /^Open/ }).waitFor();
    },
    data: { ...bothData, sessions: [], gitHub: mergingOnGitHub(now, false, true) },
  },
  {
    board: "GH-yours",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: /^Search: find a place/ }).click();
      await p.getByRole("button", { name: /^Work through comments/ }).click();
      await p.getByRole("heading", { name: "Comments on the whole pull request" }).waitFor();
      await p.mouse.move(0, 0);
    },
    data: { ...bothData, sessions: [], ...yoursOnGitHub(now) },
  },
  {
    board: "PL-reading",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByRole("heading", { name: /^Review Anna/ }).waitFor(),
    data: {
      ...listData,
      inbox: {
        state: "synced",
        at: new Date(now - 60_000).toISOString(),
        pulls: readingList(now),
        failures: [],
        error: null,
      },
    },
  },
  {
    board: "PL-reading-second",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByRole("heading", { name: /^Review Anna/ }).waitFor(),
    data: { ...listData, inbox: inboxOf(readingSecondList(now)) },
  },
  { board: "PL-own", keys: ["Meta+Shift+p"], open: openOwn, data: listData },
  {
    board: "PL-merge",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Receipt email: show VAT per line" }).click();
      await p.getByRole("button", { name: /^Merge…/ }).click();
      await p.getByRole("button", { name: "Ways to merge" }).click();
    },
    data: listData,
  },
  {
    board: "PL-yours",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p
        .getByRole("radiogroup", { name: "Show" })
        .getByText(/^Yours/)
        .click();
      await p.getByRole("button", { name: "Account header: split layout" }).click();
      await p.getByRole("button", { name: /^Draft answers/ }).waitFor();
    },
    data: listData,
  },
  {
    board: "PL-view",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Order history: load more orders as you scroll" }).waitFor();
      await p.keyboard.press("v");
      await p.getByRole("menuitem", { name: /^Only one repository/ }).click();
      await p.getByRole("menuitem", { name: "shop-api" }).click();
      await p.getByRole("button", { name: /^Checkout: retry/ }).waitFor();
      await p.keyboard.press("v");
      await p.getByRole("menuitemcheckbox", { name: "Only shop-api" }).hover();
    },
    data: listData,
  },
  {
    board: "PL-find",
    keys: ["Meta+Shift+p"],
    open: (p) => find(p, "ledger"),
    data: listData,
  },
  {
    board: "PL-find-none",
    keys: ["Meta+Shift+p"],
    open: (p) => find(p, "refund policy"),
    data: listData,
  },
  ...Object.entries(syncStates).map(([board, inbox]) => ({
    board,
    keys: ["Meta+Shift+p"],
    open: (p: Page) => p.getByRole("heading", { name: "Pull requests", exact: true }).waitFor(),
    data: { ...listData, inbox },
  })),
  {
    board: "PL-missing",
    keys: ["Meta+Shift+p"],
    open: (p) => p.getByRole("button", { name: /^Import prices/ }).click(),
    data: { ...listData, inbox: inboxOf(missingList(now)) },
  },
  {
    board: "PL-folds",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: "Order history: load more orders as you scroll" }).click();
      await p.getByRole("button", { name: "5 dependency updates" }).click();
      await p
        .locator(".kd-list")
        .getByRole("button", { name: /^Review 4 together/ })
        .waitFor();
    },
    data: listData,
  },
];
writesBesideBoards(BOARDS);

// The canvas draws the list's other widths in one theme each.
describe("an open pull request at other widths beside its board", () => {
  it.each([
    { board: "PL-list-narrow", from: "PL-list", mode: "latte", width: 900, height: 1000 },
    { board: "PL-list-ultrawide", from: "PL-list", mode: "mocha", width: 3440, height: 1440 },
    { board: "PL-own-narrow", from: "PL-own", mode: "latte", width: 900, height: 1000 },
    { board: "PL-own-ultrawide", from: "PL-own", mode: "mocha", width: 3440, height: 1440 },
    { board: "PL-missing-narrow", from: "PL-missing", mode: "latte", width: 900, height: 1000 },
    { board: "PL-missing-ultrawide", from: "PL-missing", mode: "mocha", width: 3440, height: 1440 },
    { board: "PL-view-narrow", from: "PL-view", mode: "latte", width: 900, height: 1000 },
    { board: "PL-view-ultrawide", from: "PL-view", mode: "mocha", width: 3440, height: 1440 },
  ] as const)(
    "writes $board in $mode",
    async ({ board, from, mode, width, height }) => {
      const wide = BOARDS.find((b) => b.board === from);
      if (!wide) throw new Error(`No ${from} board to take the list from`);
      const page = await browser.newPage({
        viewport: { width, height },
        colorScheme: mode === "mocha" ? "dark" : "light",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      await page.addInitScript(installBridge, wide.data);
      await page.goto(url);
      await windowReady(page);
      for (const key of wide.keys) await page.keyboard.press(key);
      await wide.open(page);
      // Beside the list where there is room, else under its row.
      const panel = page.locator(".kd-pull-panel");
      await (width > 2000 ? panel : page.locator(".kd-list-body")).waitFor();
      if (board === "PL-list-ultrawide") await expect.poll(() => panel.locator(".kd-tour-code").count()).toBe(3);
      expect([await panel.count(), await page.locator(".kd-list-body").count()]).toEqual(
        width > 2000 ? [1, 0] : [0, 1],
      );
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect(await brokenLabels(page)).toEqual([]);
      const build = await page.screenshot({ path: resolve(out, "build", `${board}-${mode}.png`) });
      const render = readFileSync(resolve(boards, `${board}-${mode}.png`));
      await sideBySide(page, `${board} · ${mode}`, render, build, resolve(out, `${board}-${mode}.png`), width, height);
      await page.close();
    },
    60_000,
  );
});
