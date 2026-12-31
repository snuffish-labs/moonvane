import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import type { Browser, Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import {
  failedBuild,
  foundWork,
  myWork,
  SPLIT,
  sprint50,
  sprint51,
  sprint52,
  standUp,
  TEAMMATES,
} from "../../src/renderer/example/devops-data.js";
import { ITEMS } from "../../src/renderer/example/item-data.js";
import { FAILED_JOBS, FAILED_LOG, pipelineRuns } from "../../src/renderer/example/pipelines-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import type { BothRuns } from "../../src/shared/ipc.js";
import { launch } from "./pages.js";
import { windowReady } from "./window-ready.js";

/**
 * Opens the Work views that no other visual test shows, with the example data of their mockups, screenshots each to
 * dist/screenshots from 900 px to ultrawide and runs axe over it.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4186, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await launch();
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

const now = Date.now();
const base: BridgeData = {
  ...{ past: [], decisions: "[]", sessions: [], waiting: [], inbox: { state: "signed-out" }, diffs: [] },
  work: myWork(now),
  builds: failedBuild(now, [9052]),
};
const row = (name: RegExp) => async (p: Page) => {
  await p.getByRole("button", { name }).focus();
  await p.keyboard.press("l");
};
const sprint = async (p: Page) => {
  await p.getByRole("tab", { name: "Sprint" }).click();
  await p.getByRole("button", { name: /^Sprint: / }).waitFor();
};

/** Runs with a repository, a pipeline and a build as long as a team names them. */
function longNames(): BothRuns {
  const { azure, gitHub } = pipelineRuns(now);
  if (azure.state !== "synced") throw new Error("the example has no runs in Azure DevOps");
  const names = {
    repository: "shop-payments-api",
    pipeline: "shop-payments - Merge Queue",
    number: "Merge queue 20261230.14",
  };
  return { azure: { ...azure, items: azure.items.map((r) => ({ ...r, ...names })) }, gitHub };
}

/** A run that failed, with more jobs and more of a log than a window has room for. */
const longRun: BridgeData = {
  ...base,
  pipelines: {
    runs: pipelineRuns(now),
    jobs: {
      3127: {
        ...FAILED_JOBS,
        jobs: [
          ...FAILED_JOBS.jobs,
          ...Array.from({ length: 60 }, (_, i) => ({ ...FAILED_JOBS.jobs[0], id: `more-${i}`, name: `Shard ${i}` })),
        ] as typeof FAILED_JOBS.jobs,
      },
    },
    log: { ...FAILED_LOG, log: `${"  ✓ cart keeps its lines (12 ms)\n".repeat(200)}${FAILED_LOG.log}` },
  },
};
const openRun = async (p: Page) => {
  await p.getByRole("tab", { name: "Pipelines" }).click();
  await p.getByRole("button", { name: "Show VAT on every line" }).click();
  await p.keyboard.press("Enter");
};

type View = {
  name: string;
  data: BridgeData;
  open: (p: Page) => Promise<void>;
  ready: (p: Page) => ReturnType<Page["locator"]>;
  /** What axe looks at: a sheet without the page under it, whose keys the sheet has, or the view and its button. */
  of?: string;
};
const VIEWS: View[] = [
  {
    name: "my-build-failed",
    data: base,
    open: row(/^Refund webhook writes/),
    ready: (p) => p.getByRole("button", { name: /^Fix in a session/ }),
  },
  {
    name: "my-untouched",
    data: base,
    open: row(/^Replace the old currency list/),
    ready: (p) => p.getByRole("button", { name: /^Keep it/ }),
  },
  {
    name: "stand-up",
    data: { ...base, standUp: standUp(now) },
    open: (p) => p.getByRole("button", { name: /^Stand-up/ }).click(),
    ready: (p) => p.getByRole("button", { name: /^Copy/ }),
    of: ".kd-sheet",
  },
  {
    name: "all-items",
    data: { ...base, sprint: sprint51(now), found: foundWork(now) },
    open: (p) => p.getByRole("tab", { name: "All items" }).click(),
    ready: (p) => p.getByRole("heading", { name: /^214 open items/ }),
  },
  {
    name: "pipelines-long-names",
    data: { ...base, pipelines: { runs: longNames(), jobs: { 3127: FAILED_JOBS }, log: FAILED_LOG } },
    open: async (p) => {
      await p.getByRole("tab", { name: "Pipelines" }).click();
      await p.getByRole("button", { name: "Show VAT on every line" }).click();
    },
    ready: (p) => p.getByText("shows VAT per line"),
    of: "main, .kd-runs-button",
  },
  {
    name: "pipeline-run",
    data: longRun,
    open: openRun,
    ready: (p) => p.getByText("shows VAT per line"),
    of: "main",
  },
  {
    name: "sprint-previous",
    data: { ...base, sprint: sprint50(now) },
    open: sprint,
    ready: (p) => p.getByRole("heading", { name: /^Sprint 50 finished/ }),
  },
  {
    name: "sprint-view-menu",
    data: { ...base, sprint: sprint52(now) },
    open: async (p) => {
      await sprint(p);
      await p.keyboard.press("v");
    },
    ready: (p) => p.getByRole("menuitemradio", { name: "Person" }),
  },
  {
    name: "item-split",
    data: {
      ...base,
      ...{ sprint: sprint52(now), items: { 9063: { ...ITEMS.item, id: 9063 } }, split: SPLIT, teammates: TEAMMATES },
    },
    open: async (p) => {
      await sprint(p);
      await p.getByRole("button", { name: /^Pay with a gift card/ }).focus();
      await p.keyboard.press("t");
    },
    ready: (p) => p.getByRole("button", { name: /^Create 6 tasks/ }),
    of: ".kd-sheet",
  },
];

/** The buttons of the panel beside the list that end outside the window. */
const cutOff = (p: Page) =>
  p.evaluate(() =>
    [...document.querySelectorAll(".kd-item-panel button")]
      .filter((b) => b.getBoundingClientRect().right > innerWidth)
      .map((b) => b.textContent),
  );

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("the Work views in %s", (mode, colorScheme) => {
  it.each(VIEWS)(
    "shows $name from 900 px to ultrawide, without a serious axe issue",
    async ({ name, data, open, ready, of = "html" }) => {
      const wrong: string[] = [];
      const window = await browser.newPage({
        viewport: { width: 1440, height: 900 },
        colorScheme,
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      window.setDefaultTimeout(10_000);
      window.on("pageerror", (e) => wrong.push(e.message));
      await window.addInitScript(installBridge, withEntries(data));
      await window.goto(url);
      await windowReady(window);
      await window.keyboard.press("Meta+Shift+d");
      await open(window);
      await ready(window).waitFor();
      await window.addScriptTag({ content: axe.source });
      for (const [width, height] of [
        [900, 812],
        [1440, 900],
        [3440, 1440],
      ] as const) {
        await window.setViewportSize({ width, height });
        await window.screenshot({ path: resolve(shots, `${name}-${width}-${mode}.png`) });
        const spills = await window.evaluate(() => document.documentElement.scrollWidth > innerWidth);
        if (spills) wrong.push(`wider than ${width}`);
        wrong.push(...(await cutOff(window)).map((name) => `${width}: outside the window: ${name}`));
        const results = (await window.evaluate(`axe.run("${of}")`)) as axe.AxeResults;
        for (const v of results.violations)
          if (v.impact === "serious" || v.impact === "critical")
            wrong.push(`${width}: ${v.id} ${v.nodes.map((n) => n.target).join(", ")}`);
      }
      await window.close();
      expect(wrong).toEqual([]);
    },
    30_000,
  );
});

it("keeps the Pipelines button's words in its spoken name where a narrow window hides them", async () => {
  const window = await browser.newPage({ viewport: { width: 800, height: 812 }, reducedMotion: "reduce" });
  await window.addInitScript(installBridge, withEntries({ ...base, pipelines: { runs: pipelineRuns(now), jobs: {} } }));
  await window.goto(url);
  await windowReady(window);
  const button = window.getByRole("button", { name: /^Pipelines: 2 failed · 2 run / });
  await button.waitFor();
  // Its ring and its key are all that is seen.
  expect((await button.boundingBox())?.width).toBeLessThan(80);
  await window.close();
});

it("puts a run's log beside its jobs on a wide page, each scrolling by itself, and under them on a narrower one", async () => {
  const window = await browser.newPage({
    viewport: { width: 1920, height: 1080 },
    reducedMotion: "reduce",
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  window.setDefaultTimeout(10_000);
  await window.addInitScript(installBridge, withEntries(longRun));
  await window.goto(url);
  await windowReady(window);
  await window.keyboard.press("Meta+Shift+d");
  await openRun(window);
  const jobs = window.getByRole("list", { name: "Jobs" });
  const log = window.getByRole("region", { name: "Log of Run the unit tests" });
  await log.getByText("shows VAT per line").waitFor();
  const boxes = async () => {
    const [list, said] = [await jobs.boundingBox(), await log.boundingBox()];
    if (!list || !said) throw new Error("the jobs or the log don't show");
    return { list, said };
  };

  const wide = await boxes();
  expect(wide.said.x).toBeGreaterThan(wide.list.x + wide.list.width);
  expect(wide.said.y).toBeLessThan(wide.list.y);
  expect(wide.said.y + wide.said.height).toBeLessThan(1080);
  // The log goes to its end, and the jobs and what can be done stay where they were.
  await log.getByText("1 of 212 tests failed").scrollIntoViewIfNeeded();
  expect((await jobs.boundingBox())?.y).toBe(wide.list.y);
  expect(await window.getByRole("button", { name: /^Fix in a session/ }).isVisible()).toBe(true);
  // Another log starts at its top.
  await window.getByRole("button", { name: /^Install/ }).click();
  const install = window.getByRole("region", { name: "Log of Install" });
  await install.getByText("cart keeps its lines").first().waitFor();
  expect(await install.locator(".kd-run-log").evaluate((e) => e.scrollTop)).toBe(0);
  await window.getByRole("button", { name: /^Run the unit tests/ }).click();
  await log.getByText("shows VAT per line").waitFor();

  await window.setViewportSize({ width: 1440, height: 900 });
  const narrow = await boxes();
  expect(narrow.said.x).toBeLessThan(narrow.list.x + narrow.list.width);
  expect(narrow.said.y).toBeGreaterThanOrEqual(narrow.list.y + narrow.list.height);
  await window.close();
});
