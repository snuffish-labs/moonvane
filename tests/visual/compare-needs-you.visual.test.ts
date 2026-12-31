import { resolve } from "node:path";
import axe from "axe-core";
import type { Page } from "playwright-core";
import { expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { failedBuild } from "../../src/renderer/example/devops-data.js";
import { pushed } from "../../src/renderer/example/needs-you-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { browser, builtWindow, out, url, writesBesideBoards } from "./compare-boards.js";
import { needsYou } from "./needs-you-data.js";
import { windowReady } from "./window-ready.js";

/** Needs you's part of `npm run compare`: the list with each kind of entry open beside it, and how it holds up at other sizes. */
builtWindow(4425);
const shots = resolve(out, "..");

/** Goes down the list to the entry with this heading. */
const downTo = (steps: number, heading: string | RegExp) => async (p: Page) => {
  await p.getByRole("region", { name: "Your sessions" }).waitFor();
  for (let i = 0; i < steps; i++) await p.keyboard.press("j");
  await p.locator(".kd-needs-read").getByText(heading).waitFor();
};

writesBesideBoards(
  [
    { board: "NY-question", open: downTo(0, "Which formats should the search take?") },
    { board: "NY-approval", open: downTo(1, "Edit vat.ts?") },
    {
      board: "NY-held",
      open: async (p: Page) => {
        await downTo(1, "Edit vat.ts?")(p);
        // The card takes no key until it has stood a moment, and once it has, another press would send the answer.
        const held = p.getByText("Held · Refund reasons");
        const allow = async () => {
          if ((await held.count()) === 0) await p.keyboard.press("Meta+Enter");
          return held.count();
        };
        await expect.poll(allow, { interval: 300 }).toBe(1);
      },
    },
    {
      board: "NY-mention",
      open: async (p: Page) => {
        await downTo(3, /^Retry declined card payments/)(p);
        await p.getByRole("link", { name: "#9052" }).waitFor();
      },
    },
    {
      board: "NY-comments",
      open: async (p: Page) => {
        await downTo(6, "5 new comments from Jonas B. and Mira K.")(p);
        await p.getByRole("link", { name: "keepsRunCompleted" }).waitFor();
      },
    },
    {
      board: "NY-earlier",
      open: async (p: Page) => {
        const row = p.getByRole("button", { name: /^Placement of the reason/ });
        await row.click();
        await p.getByRole("region", { name: "After it" }).getByText("Under the row it is.").waitFor();
        // The board has the end of the list.
        await p.locator(".kd-needs-list").evaluate((list) => {
          list.scrollTop = list.scrollHeight;
        });
      },
    },
    // The third part of a wide window: what the open entry is about.
    ...(
      [
        ["NY-wide-question", 0, "Which formats should the search take?", "Changed so far"],
        ["NY-wide-mention", 3, /^Retry declined card payments/, "Named here"],
        ["NY-wide-comments", 6, "5 new comments from Jonas B. and Mira K.", "Where it stands"],
      ] as const
    ).map(([board, steps, heading, last]) => ({
      board,
      open: async (p: Page) => {
        await p.setViewportSize({ width: 3440, height: 1360 });
        await downTo(steps, heading)(p);
        await p.getByRole("complementary", { name: "What it is about" }).getByText(last).waitFor();
        if (board === "NY-wide-mention") await p.getByText("Show VAT per line on the receipt email").waitFor();
        if (board === "NY-wide-comments")
          await p.getByRole("figure", { name: "RefundTemplate.ts, line 106" }).waitFor();
      },
    })),
  ].map((board) => ({ ...board, keys: ["Meta+0"], data: needsYou })),
);

/** Those of the boards, a failed build and two pushes. */
const allKinds: BridgeData = withEntries({
  ...needsYou,
  sessions: [...needsYou.sessions, ...pushed.map((s) => ({ ...s, id: `push-${s.id}` }))],
  builds: failedBuild(Date.now()),
});

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)(
  "keeps each entry's buttons in sight, and nothing cut off, at any width (%s)",
  async (mode, colorScheme) => {
    const page = await browser.newPage({
      colorScheme,
      reducedMotion: "reduce",
      viewport: { width: 1440, height: 700 },
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await page.addInitScript(installBridge, allKinds);
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+0");
    await page.addScriptTag({ content: axe.source });
    const rows = page.locator(".kd-needs-group .kd-needs-row:not(.kd-needs-past)");
    await expect.poll(() => rows.count()).toBe(10);
    // The last is the first of Earlier.
    for (let i = 0; i < 11; i++) {
      if (i > 0) await page.keyboard.press("j");
      const kind = (await page.locator(".kd-needs-read").getAttribute("data-kind")) ?? "earlier";
      // What people wrote is loaded with the first of them.
      if (kind === "mention" || kind === "comments") await page.locator(".kd-needs-words").first().waitFor();
      if (kind === "earlier") await page.getByRole("region", { name: "After it" }).waitFor();
      for (const width of [800, 1440, 3440]) {
        await page.setViewportSize({ width, height: 700 });
        const held = await page.evaluate(() => {
          const cut = [...document.querySelectorAll(".kd-needs-open, .kd-needs-list, .kd-needs-foot, .kd-needs-about")];
          return {
            sideways: cut.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.className),
            under: [...document.querySelectorAll(".kd-needs-foot .kd-button")].filter(
              (b) => b.getBoundingClientRect().bottom > innerHeight,
            ).length,
          };
        });
        expect({ i, kind, width, ...held }).toEqual({ i, kind, width, sideways: [], under: 0 });
        await page.screenshot({ path: resolve(shots, `needs-you-${i}-${kind}-${width}-${mode}.png`) });
      }
      const results = (await page.evaluate("axe.run('.kd-needs')")) as axe.AxeResults;
      expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
      await page.setViewportSize({ width: 1440, height: 700 });
    }
    await page.close();
  },
  90_000,
);

it("keeps a row's age and its place in sight beside a long title", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  const title = "Show why a refund failed, for each of the payment providers the shop uses today and in the export";
  await page.addInitScript(
    installBridge,
    withEntries({ ...needsYou, comments: needsYou.comments?.map((c) => ({ ...c, title })) ?? [] }),
  );
  await page.goto(url);
  await windowReady(page);
  await page.keyboard.press("Control+0");
  const row = page.getByRole("region", { name: "Your pull requests" }).getByRole("button");
  await row.waitFor();
  await page.screenshot({ path: resolve(shots, "needs-you-long-title.png") });
  const { age, cut, height, other } = await row.evaluate((el) => {
    const right = (of: string) => el.querySelector(of)?.getBoundingClientRect().right ?? Number.NaN;
    const words = [".kd-needs-row-text", ".kd-needs-row-about"].map((of) => el.querySelector(of));
    return {
      age: right(".kd-needs-age") <= el.getBoundingClientRect().right,
      cut: words.map((w) => (w?.scrollWidth ?? 1) > (w?.clientWidth ?? 0)),
      height: el.getBoundingClientRect().height,
      other: document.querySelector(".kd-needs-row")?.getBoundingClientRect().height,
    };
  });
  expect({ age, cut }).toEqual({ age: true, cut: [false, false] });
  expect(height).toBe(other);
  await page.close();
});
