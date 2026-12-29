import { resolve } from "node:path";
import axe from "axe-core";
import { expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { lateDiff, lateList, latePushList } from "../helpers/late-pushes.js";
import { browser, builtWindow, out, url, writesBesideBoards } from "./compare-boards.js";
import { inboxOf, now, past, sessions } from "./compare-data.js";
import { brokenLabels } from "./labels.js";
import { windowReady } from "./window-ready.js";

/** Your approved pull request that a teammate pushed to since, beside its board, part of `npm run compare`. */
builtWindow(4451);

const NAME = "Receipt email: show VAT per line";
const data: BridgeData = {
  ...{ past, sessions, waiting: [], diffs: [], pullDiffs: [lateDiff], iterations: latePushList },
  inbox: inboxOf(lateList(now)),
};

writesBesideBoards([
  {
    board: "PL-pushed",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: NAME }).click();
      await p.mouse.move(5, 5);
    },
    data,
  },
  {
    board: "PL-merge-pushed",
    keys: ["Meta+Shift+p"],
    open: async (p) => {
      await p.getByRole("button", { name: NAME }).click();
      await p.getByRole("button", { name: /^Merge…/ }).click();
      await p.getByRole("dialog", { name: "Merge !1477 into main?" }).waitFor();
      await p.mouse.move(5, 5);
    },
    data,
  },
]);

it.each(["dark", "light"] as const)(
  "opens the push with ↵, after which it is ready to merge, in %s",
  async (colorScheme) => {
    const page = await browser.newPage({
      ...{ viewport: { width: 1440, height: 900 }, colorScheme, reducedMotion: "reduce" },
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    page.setDefaultTimeout(10_000);
    await page.addInitScript(installBridge, withEntries(data));
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+Shift+p");
    const panel = page.getByRole("complementary", { name: NAME });
    await page.getByRole("button", { name: NAME }).click();
    await panel.getByText("Jonas pushed 1 commit after they approved.").waitFor();
    await page.addScriptTag({ content: axe.source });
    const { violations } = (await page.evaluate("axe.run('.kd-pull-panel')")) as axe.AxeResults;
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(", ")}`)).toEqual([]);
    await page.keyboard.press("Enter");
    await page.getByText("Iteration 2 → 3").waitFor();
    await page.getByText("Math.round").first().waitFor();
    expect(await brokenLabels(page)).toEqual([]);
    await page.screenshot({ path: resolve(out, "build", `PL-pushed-seen-${colorScheme}.png`) });
    await page.keyboard.press("Escape");
    await panel.getByText("Approved, build passed.").waitFor();
    await panel.getByRole("button", { name: /^Merge…/ }).waitFor();
    await page.close();
  },
  60_000,
);
