import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { failedBuild, foundWork, myWork, sprint51 } from "../../src/renderer/example/devops-data.js";
import { itemData, story } from "../../src/renderer/example/item-data.js";
import { performanceDay } from "../../src/renderer/example/performance-data.js";
import { FAILED_JOBS, FAILED_LOG, pipelineRuns } from "../../src/renderer/example/pipelines-data.js";
import { pastPlan } from "../../src/renderer/example/plans-data.js";
import { discussions, THREADS } from "../../src/renderer/example/thread-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { browser, builtWindow, url } from "./compare-boards.js";
import { past } from "./past-sessions.js";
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

const VIEWS: { name: string; open: (p: Page) => Promise<void>; parts: string[] }[] = [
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
];

async function helpOn(
  open: (p: Page) => Promise<void>,
  width = 1440,
  height = 900,
  colorScheme: "dark" | "light" = "dark",
) {
  const userAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
  const page = await browser.newPage({ viewport: { width, height }, colorScheme, userAgent });
  await page.addInitScript(installBridge, withEntries(data));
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
  const page = await helpOn(viewOf("my-work").open);
  await page.keyboard.press("Shift+Tab");
  expect(await openBox(page)).toBe("A work item");
  const title = "Email the customer when the last retry fails";
  await page.locator(".kd-list").getByRole("button", { name: title, exact: true }).click();
  await page.getByRole("complementary").getByRole("heading", { name: title }).waitFor();
  expect([await openBox(page), await focused(page)]).toEqual(["A work item", title]);
  await page.close();
});

it("opens the guide with G on a part that stands in a list", async () => {
  const page = await helpOn(viewOf("threads").open);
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
  const page = await helpOn(toItem);
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.getByRole("complementary", { name: "Details" }).waitFor({ state: "hidden" });
  await page.keyboard.press("Shift+Tab");
  expect(await openBox(page)).toBe("Reply to your team");
  await page.close();
});

it("leaves L in History to the preview's first button", async () => {
  const page = await helpOn(viewOf("history").open);
  // The first part's box stands over the rows.
  await page.keyboard.press("Shift+Tab");
  await page.locator(".kd-list-title").last().click();
  await page.keyboard.press("l");
  expect(await focused(page)).toMatch(/^Reopen/);
  await page.close();
});

describe.each(VIEWS)("help on $name", ({ name, open, parts }) => {
  it.each([
    ["dark", 1440, 900],
    ["light", 1280, 640],
  ] as const)("keeps each part's box in sight, in %s at %i×%i", async (colorScheme, width, height) => {
    const page = await helpOn(open, width, height, colorScheme);
    const box = page.locator(".kd-help-box");
    mkdirSync(shots, { recursive: true });
    const seen: string[] = [];
    const marks = await page.locator(".kd-help-mark").count();
    for (let i = 0; i < marks; i++) {
      seen.push((await box.getAttribute("aria-label")) ?? "");
      await page.keyboard.press("Enter");
      await page.locator(".kd-help-section > *").first().waitFor();
      const at = await box.boundingBox();
      const foot = await page.locator(".kd-keys-bar").last().boundingBox();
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
