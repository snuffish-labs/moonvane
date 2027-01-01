import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Card } from "@moonvane/core";
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { cartChecklist, cartHello } from "../../src/renderer/example/cart.js";
import { CSV_DIFFS, csvDone } from "../../src/renderer/example/cloud-csv-data.js";
import { itsRules } from "../../src/renderer/example/coordinator-data.js";
import { failedBuild, foundWork, myWork, sprint51 } from "../../src/renderer/example/devops-data.js";
import { itemData, story } from "../../src/renderer/example/item-data.js";
import { performanceDay } from "../../src/renderer/example/performance-data.js";
import { FAILED_JOBS, FAILED_LOG, pipelineRuns } from "../../src/renderer/example/pipelines-data.js";
import { pastPlan } from "../../src/renderer/example/plans-data.js";
import {
  boardPushes,
  boardPushRead,
  boardThreads,
  foundPull,
  pullDiffs,
  teamReview,
  walkedPull,
  yourFailedBuilds,
  yourFailedPull,
  yourNextSteps,
  yourPushes,
  yourThreads,
} from "../../src/renderer/example/pull-review-data.js";
import { discussions, THREADS } from "../../src/renderer/example/thread-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { keyOf } from "../../src/renderer/pulls/next.js";
import { agentsHello } from "./agents-board.js";
import { browser, builtWindow, url } from "./compare-boards.js";
import { inboxOf, sessions as inFolders, pulls } from "./compare-data.js";
import { past } from "./past-sessions.js";
import { receipts } from "./receipts.js";
import { windowReady } from "./window-ready.js";

/** Turns help on in each view beside Needs you, and goes through its parts at two sizes: every box has to be in sight. */
builtWindow(4188);
const shots = resolve(import.meta.dirname, "..", "..", "dist", "screenshots");

const now = Date.now();
const { day, hour, usedNow, sessions } = performanceDay(now);
const data: BridgeData = {
  ...itemData,
  ...{
    past,
    decisions: "[]",
    pastPlans: [{ ...pastPlan, ran: pastPlan.ran.map((r) => ({ ...r, session: past[0]?.sessionId ?? "" })) }],
    waiting: [],
    inbox: { state: "signed-out" },
    diffs: [],
  },
  ...{ work: myWork(now), builds: failedBuild(now, [9052]), sprint: sprint51(now), found: foundWork(now) },
  ...{ discussions: discussions(THREADS), performance: { day, hour }, usedNow, sessions },
  pipelines: { runs: pipelineRuns(now), jobs: { 3127: FAILED_JOBS }, log: FAILED_LOG },
};
/** A teammate's pull request with all there is to say of one: a skill's findings, threads and pushes. */
const teammates = { ...foundPull, firstRead: walkedPull.firstRead };
const review: BridgeData = {
  ...{ past, sessions: inFolders, waiting: [], diffs: [], pullDiffs, threads: boardThreads },
  inbox: inboxOf([teammates, ...pulls.slice(1)]),
  ...{ iterations: boardPushes, pushRead: boardPushRead, findings: { [keyOf(teammates)]: [teamReview] } },
};
const own: BridgeData = {
  ...review,
  ...{ inbox: inboxOf([yourFailedPull]), threads: yourThreads, suggestions: yourNextSteps },
  ...{ iterations: yourPushes, builds: yourFailedBuilds },
};
const inReview = (tab: string) => async (p: Page) => {
  await p.keyboard.press("Meta+Shift+P");
  await p.locator(".kd-pulls-main").getByRole("button", { name: teammates.title }).click();
  await p.getByRole("button", { name: "Start review" }).click();
  await p.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
};
const inOwn = (tab: string) => async (p: Page) => {
  await p.keyboard.press("Meta+Shift+P");
  await p.getByRole("button", { name: "Work through comments" }).click();
  await p.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
};

const work = (tab: string) => async (p: Page) => {
  await p.keyboard.press("Meta+Shift+D");
  await p.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
};

const toItem = async (p: Page) => {
  await work("My work")(p);
  await p.locator(".kd-list").getByRole("button", { name: story.title, exact: true }).click();
  const beside = p.getByRole("complementary", { name: `#${story.id}` });
  await beside.getByRole("button", { name: /^Open/ }).click();
  await p.getByRole("complementary", { name: "Details" }).waitFor();
};

const VIEWS: { name: string; open: (p: Page) => Promise<void>; parts: string[]; data?: BridgeData }[] = [
  {
    name: "history",
    open: async (p) => {
      await p.keyboard.press("Meta+H");
      await p.getByRole("radio", { name: /^Plans/ }).waitFor({ state: "attached" });
    },
    parts: ["Your past sessions", "Show one kind", "Go on from here"],
  },
  {
    name: "performance",
    open: (p) => p.getByRole("button", { name: /^Performance: CPU/ }).click(),
    parts: ["What uses your computer", "Look back", "Have Claude look into it"],
  },
  {
    name: "my-work",
    open: work("My work"),
    parts: ["The tabs of Work", "What is yours", "A build that failed", "Nobody has touched these", "A work item"],
  },
  { name: "sprint", open: work("Sprint"), parts: ["The tabs of Work", "Your team's sprint", "A work item"] },
  { name: "threads", open: work("Threads"), parts: ["The tabs of Work", "Who waits for whom", "Reply to your team"] },
  { name: "all-items", open: work("All items"), parts: ["The tabs of Work", "Any item", "A work item"] },
  {
    name: "pipelines",
    open: work("Pipelines"),
    parts: ["The tabs of Work", "What your pipelines run", "Why a run failed"],
  },
  {
    name: "work-item",
    open: toItem,
    parts: ["A work item", "Change the text", "Is it done?", "Break it into tasks", "Reply to your team", "Move it"],
  },
  {
    name: "pulls",
    open: async (p) => {
      await p.keyboard.press("Meta+Shift+P");
      await p.locator(".kd-pulls-main").getByRole("button", { name: teammates.title }).click();
    },
    parts: ["Which to look at next", "Show only some", "The picked one"],
    data: review,
  },
  {
    name: "your-pulls",
    open: (p) => p.keyboard.press("Meta+Shift+P"),
    parts: ["Which to look at next", "Show only some", "Have Claude start on it"],
    data: own,
  },
  {
    name: "pull-overview",
    open: inReview("Overview"),
    parts: ["The parts of a review", "Get the picture first", "Finish your review"],
    data: review,
  },
  {
    name: "pull-files",
    open: inReview("Files"),
    parts: ["The parts of a review", "What to read", "The file you are reading"],
    data: review,
  },
  {
    name: "pull-findings",
    open: inReview("Findings"),
    parts: ["The parts of a review", "What a review skill found"],
    data: review,
  },
  {
    name: "pull-threads",
    open: inReview("Threads"),
    parts: ["The parts of a review", "What was said"],
    data: review,
  },
  {
    name: "pull-pushes",
    open: inReview("Iterations"),
    parts: ["The parts of a review", "What a push changed"],
    data: review,
  },
  {
    name: "own-comments",
    open: inOwn("Comments"),
    parts: ["Your pull request", "Work through the comments", "When you are done"],
    data: own,
  },
  {
    name: "own-checks",
    open: inOwn("Checks"),
    parts: ["Your pull request", "What stops the merge", "When you are done"],
    data: own,
  },
  {
    name: "own-pushes",
    open: inOwn("Iterations"),
    parts: ["Your pull request", "What you pushed", "When you are done"],
    data: own,
  },
  {
    name: "session-review",
    open: async (p) => {
      await p.keyboard.press("Meta+3");
      await p.keyboard.press("Meta+Shift+R");
    },
    parts: ["Pick what to compare", "Answer Claude", "What to read"],
    data: { ...{ past, sessions: inFolders, waiting: [], inbox: { state: "signed-out" } }, diffs: pullDiffs },
  },
  {
    name: "cloud-review",
    open: async (p) => {
      await p.keyboard.press("Meta+1");
      await p.getByRole("button", { name: /^Review/ }).click();
    },
    parts: ["A cloud session's changes", "What to read"],
    data: { ...csvDone, diffs: CSV_DIFFS },
  },
];

/** A session's chat, and the others beside it, from what its host says. */
const inChat = (...said: object[]): BridgeData => ({
  ...{ past, sessions: inFolders, waiting: [], inbox: { state: "signed-out" }, diffs: [], said: { "1": said } },
});
const question: Card = {
  ...{ id: "c", kind: "question" },
  questions: [
    {
      ...{ question: "What should happen to receipts you already sent?", header: "Old receipts", multiSelect: false },
      options: [
        { label: "Leave them", description: "They keep the amounts the customer saw." },
        { label: "Correct them", description: "" },
      ],
    },
  ],
};
VIEWS.push(
  {
    name: "chat",
    open: async (p) => {
      await p.keyboard.press("Meta+1");
      await p.getByRole("region", { name: "Surface stage" }).getByText("279.92").first().waitFor();
    },
    parts: ["What Claude did", "Look closer", "Write to Claude", "What Claude shows"],
    data: inChat(cartHello(now, false), receipts),
  },
  {
    name: "chat-asks",
    open: async (p) => {
      await p.keyboard.press("Meta+1");
      await p.getByText("Claude has a question").first().waitFor();
      await p.keyboard.press("Meta+Shift+A");
      await p.getByRole("region", { name: "Subagents" }).getByText("3 work").waitFor();
    },
    parts: ["How far it is", "Look closer", "Claude waits for you", "Write to Claude", "Claude's subagents"],
    data: inChat({ ...agentsHello(now, true), checklist: cartChecklist(4), cards: [question] }),
  },
  {
    name: "chat-failed",
    open: async (p) => {
      await p.keyboard.press("Meta+1");
      await p.locator(".kd-starting").waitFor();
    },
    parts: ["How the start goes"],
    data: inChat({ ...cartHello(now, false), messages: [], subagents: [], auth: "failed", authError: "Not signed in" }),
  },
);

async function helpOn(
  { open, data: shown = data }: Pick<(typeof VIEWS)[number], "open" | "data">,
  width = 1440,
  height = 900,
  colorScheme: "dark" | "light" = "dark",
) {
  const userAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
  const page = await browser.newPage({ viewport: { width, height }, colorScheme, userAgent });
  await page.addInitScript(installBridge, withEntries(shown));
  await page.goto(url);
  await windowReady(page);
  await open(page);
  await page.getByRole("button", { name: /help$/ }).waitFor();
  await page.keyboard.press("Shift+F1");
  await page.locator(".kd-help-box").waitFor();
  return page;
}
const openBox = (p: Page) => p.locator(".kd-help-box").getAttribute("aria-label");
const focused = (p: Page) =>
  p.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent);
const viewOf = (name: string) => {
  const view = VIEWS.find((v) => v.name === name);
  if (!view) throw new Error(`no view ${name}`);
  return view;
};

it("keeps the part open, and the focus on the row, as another item is picked", async () => {
  const page = await helpOn(viewOf("my-work"));
  await page.keyboard.press("Shift+Tab");
  expect(await openBox(page)).toBe("A work item");
  const title = "Email the customer when the last retry fails";
  await page.locator(".kd-list").getByRole("button", { name: title, exact: true }).click();
  await page.getByRole("complementary").getByRole("heading", { name: title }).waitFor();
  expect([await openBox(page), await focused(page)]).toEqual(["A work item", title]);
  await page.close();
});

it("opens the guide with G on a part that stands in a list", async () => {
  const page = await helpOn(viewOf("threads"));
  await page.evaluate(() => {
    window.open = (to) => {
      document.title = String(to);
      return null;
    };
  });
  await page.keyboard.press("Tab");
  await page.keyboard.press("g");
  expect(await page.title()).toMatch(/#see-who-waits-for-whom$/);
  await page.close();
});

it("passes over a part that is folded away in a narrow window", async () => {
  const page = await helpOn({ open: toItem });
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.getByRole("complementary", { name: "Details" }).waitFor({ state: "hidden" });
  await page.keyboard.press("Shift+Tab");
  expect(await openBox(page)).toBe("Reply to your team");
  await page.close();
});

it("leaves L in History to the preview's first button", async () => {
  const page = await helpOn(viewOf("history"));
  // The first part's box stands over the rows.
  await page.keyboard.press("Shift+Tab");
  await page.locator(".kd-list-title").last().click();
  await page.keyboard.press("l");
  expect(await focused(page)).toMatch(/^Reopen/);
  await page.close();
});

it("leaves ↵ and G to the file tree and the code of a review", async () => {
  const page = await helpOn(viewOf("pull-files"));
  await page.evaluate(() => {
    window.open = (to) => {
      document.title = String(to);
      return null;
    };
  });
  const title = await page.title();
  const more = page.locator(".kd-help-box").getByRole("button", { name: /^Read/ });
  await page.getByRole("treeitem", { name: /retryPolicy/ }).focus();
  await page.keyboard.press("Enter");
  await page.locator('.kd-review-row[data-side="new"]').first().click();
  await page.keyboard.press("g");
  await page.keyboard.press("Enter");
  await page.locator(".kd-review-box").waitFor();
  expect([await more.getAttribute("aria-expanded"), await page.title()]).toEqual(["false", title]);
  await page.close();
});

it("scrolls the guide's text with the arrows, and leaves the list behind it", async () => {
  const page = await helpOn(viewOf("pull-threads"), 1440, 500);
  const picked = () => page.locator(".kd-threads-list [aria-current]").textContent();
  const before = await picked();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const text = page.locator(".kd-help-section");
  await text.locator("p").first().waitFor();
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => text.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await picked()).toBe(before);
  await page.close();
});

it("keeps a narrow review's file list open under its box", async () => {
  const page = await helpOn(viewOf("session-review"), 800, 800);
  await page.keyboard.press("Meta+b");
  await page.getByRole("button", { name: "Help: What to read" }).click();
  await page.keyboard.press("Enter");
  await page.locator(".kd-help-section p").first().waitFor();
  expect(await openBox(page)).toBe("What to read");
  await page.close();
});

it("ends as the Review it stands on gives way to the chat, where it starts again on its own", async () => {
  const page = await helpOn(viewOf("session-review"));
  const marks = page.locator(".kd-help-mark");
  await page.keyboard.press("Meta+Shift+R");
  await expect.poll(() => marks.count()).toBe(0);
  const inBar = page.locator(".kd-window-footer").getByRole("button", { name: /help$/ });
  await inBar.waitFor();
  await page.keyboard.press("Shift+F1");
  await expect.poll(() => openBox(page)).toBe("Write to Claude");
  await page.keyboard.press("Meta+Shift+R");
  await expect.poll(() => marks.count()).toBe(0);
  await page.close();
});

it("leaves the keys to the message you write in a chat", async () => {
  const page = await helpOn(viewOf("chat"));
  const title = await page.title();
  await page.getByRole("textbox", { name: "Message Claude" }).click();
  await page.keyboard.type("Going");
  expect(await page.getByRole("textbox", { name: "Message Claude" }).textContent()).toBe("Going");
  expect([await openBox(page), await page.title()]).toEqual(["What Claude did", title]);
  await page.close();
});

it("says news in the status bar over help's keys", async () => {
  const page = await helpOn(viewOf("chat"));
  const bar = page.locator(".kd-window-footer");
  expect(await bar.textContent()).toMatch(/next part.*done/);
  await page.setViewportSize({ width: 900, height: 900 });
  await page.keyboard.press("Meta+Shift+B");
  await expect.poll(() => bar.textContent()).toContain("The sidebar stays folded");
  expect(await bar.textContent()).not.toContain("next part");
  expect(await openBox(page)).toBe("What Claude did");
  await page.close();
});

it("isn't offered on a coordinator's pages, which cover its chat", async () => {
  const page = await helpOn({ open: (p) => p.keyboard.press("Meta+1"), data: itsRules() });
  const inBar = page.locator(".kd-window-footer").getByRole("button", { name: /help$/ });
  await page.getByRole("tab", { name: "Rules" }).click();
  await inBar.waitFor({ state: "detached" });
  await page.keyboard.press("Shift+F1");
  expect(await page.locator(".kd-mode").textContent()).toBe("NORMAL");
  await page.getByRole("tab", { name: "Conversation" }).click();
  await inBar.waitFor();
  await page.close();
});

it("leaves ↵ and Esc to a question about a turn", async () => {
  const page = await helpOn(viewOf("chat"));
  const ask = page.getByRole("group", { name: "Remove this turn" });
  const remove = async () => {
    await page.getByRole("button", { name: /^Write a failing test/ }).click({ button: "right" });
    await page.getByRole("menuitem", { name: "Remove this turn" }).click();
    await ask.waitFor();
    // A press before you can have read it does nothing.
    await page.waitForTimeout(600);
  };
  await remove();
  await page.keyboard.press("Escape");
  await ask.waitFor({ state: "detached" });
  expect(await openBox(page)).toBe("What Claude did");
  await remove();
  await page.keyboard.press("Enter");
  await expect
    .poll(async () => (await ask.count()) === 0 || (await ask.getByRole("button").first().isDisabled()))
    .toBe(true);
  expect(await page.locator(".kd-help-section").count()).toBe(0);
  await page.close();
});

it("stays on under the command line in a chat", async () => {
  const page = await helpOn(viewOf("chat"));
  await page.keyboard.press("Tab");
  await page.keyboard.press(":");
  await page.getByRole("combobox").first().waitFor();
  await page.keyboard.press("Escape");
  await expect.poll(() => page.locator(".kd-mode").textContent()).toBe("HELP");
  expect(await openBox(page)).toBe("Look closer");
  await page.close();
});

it("leaves the focus to the button that folds a checklist", async () => {
  const hello = { ...cartHello(now, true), checklist: cartChecklist(11, true) };
  const page = await helpOn({ open: (p) => p.keyboard.press("Meta+1"), data: inChat(hello) });
  await page
    .getByRole("button", { name: /^\d+ more$/ })
    .first()
    .click();
  expect(await focused(page)).toBe("Fold the list");
  await page.close();
});

it("shows the ? of a failed start after a long name", async () => {
  const from = viewOf("chat-failed");
  const long = "Round the order total once and keep the VAT per line on the receipt ".repeat(3);
  const sessions = (from.data?.sessions ?? []).map((s) => ({ ...s, title: long }));
  const page = await helpOn({ ...from, data: { ...data, ...from.data, sessions } });
  const [name, mark] = await Promise.all(
    [".kd-starting", ".kd-starting .kd-help-mark"].map((at) => page.locator(at).boundingBox()),
  );
  if (!name || !mark) throw new Error("no name or mark");
  expect(mark.x + mark.width).toBeLessThanOrEqual(name.x + name.width);
  await page.close();
});

it("marks only the chat that has the keys, and goes with them to the one beside it", async () => {
  const pane = (id: string) => ({ kind: "pane" as const, id: `p${id}`, tabs: [id], active: id });
  const root = { kind: "split" as const, id: "s", dir: "row" as const, ratio: 0.5, a: pane("1"), b: pane("2") };
  const hello = cartHello(now, false);
  const page = await helpOn({
    open: async (p) => {
      await p.keyboard.press("Meta+1");
      await expect.poll(() => p.getByText("Changed 5 files").count()).toBe(2);
    },
    data: { ...inChat(hello), said: { "1": [hello], "2": [hello] }, workspaces: [{ id: "w", root, focus: "1" }] },
  });
  const helped = () =>
    page
      .locator("[data-session]")
      .evaluateAll((all) =>
        all.filter((s) => s.querySelector(".kd-help-mark")).map((s) => s.getAttribute("data-session")),
      );
  expect(await helped()).toEqual(["1"]);
  await page.locator('[data-session="2"]').getByText("Changed 5 files").click();
  await expect.poll(helped).toEqual(["2"]);
  expect(await openBox(page)).toBe("What Claude did");
  await page.close();
});

it("opens another part when a tab that stays in the page gives way", async () => {
  const page = await helpOn(viewOf("own-comments"));
  await page.keyboard.press("Tab");
  expect(await openBox(page)).toBe("Work through the comments");
  await page.getByRole("tab", { name: /^Checks/ }).click();
  await expect.poll(() => openBox(page)).toBe("Your pull request");
  await page.close();
});

it("leaves ↵ to a step of the walkthrough", async () => {
  const page = await helpOn(viewOf("pull-overview"));
  await page.keyboard.press("Tab");
  await page.keyboard.press("j");
  await page.keyboard.press("Enter");
  await page.getByRole("tab", { name: /^Files/, selected: true }).waitFor();
  await page.close();
});

it("ends as zen mode hides the parts, and doesn't start in it", async () => {
  const page = await helpOn(viewOf("pull-files"));
  await page.keyboard.press("Shift+Z");
  await page.locator(".kd-help-box").waitFor({ state: "detached" });
  await page.keyboard.press("Shift+F1");
  expect(await page.getByRole("button", { name: /help$/ }).count()).toBe(0);
  expect(await page.locator(".kd-help-mark").count()).toBe(0);
  await page.close();
});

describe.each(VIEWS)("help on $name", ({ name, open, parts, data: shown }) => {
  it.each([
    ["dark", 1440, 900],
    ["light", 1280, 640],
  ] as const)("keeps each part's box in sight, in %s at %i×%i", async (colorScheme, width, height) => {
    const page = await helpOn({ open, ...(shown && { data: shown }) }, width, height, colorScheme);
    const box = page.locator(".kd-help-box");
    mkdirSync(shots, { recursive: true });
    const seen: string[] = [];
    const marks = await page.locator(".kd-help-mark:visible:not([inert] *)").count();
    for (let i = 0; i < marks; i++) {
      seen.push((await box.getAttribute("aria-label")) ?? "");
      await page.keyboard.press("Enter");
      await page.locator(".kd-help-section > *").first().waitFor();
      const at = await box.boundingBox();
      const foot = await page.locator("footer", { has: page.getByRole("button", { name: /help$/ }) }).boundingBox();
      if (!at || !foot) throw new Error("no box or foot");
      expect([at.x >= 0, at.y >= 0, at.x + at.width <= width, at.y + at.height <= foot.y]).toEqual(Array(4).fill(true));
      await page.keyboard.press("Enter");
      if (i === 1) await page.screenshot({ path: resolve(shots, `help-${name}-${colorScheme}.png`) });
      await page.keyboard.press("Tab");
    }
    await page.close();
    expect(seen).toEqual(parts);
  });
});
