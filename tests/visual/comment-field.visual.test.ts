import type { Page } from "playwright-core";
import { expect, it } from "vitest";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { myWork } from "../../src/renderer/example/devops-data.js";
import { issuePage } from "../../src/renderer/example/issue-page.js";
import { itemData, story } from "../../src/renderer/example/item-data.js";
import { browser, builtWindow, url } from "./compare-boards.js";
import { inboxOf, now } from "./compare-data.js";
import { azurePulls, gitHubRead } from "./github-data.js";
import { pickMore } from "./more.js";
import { settingsStub } from "./settings-bridge.js";
import { windowReady } from "./window-ready.js";

/** Writing a comment as a person does, in a real browser: jsdom has no selection or layout to test that with. */
builtWindow(4488);

const mine = myWork(now);
const ISSUE = { row: "Paste coordinates into search", field: "Write to the team on #187" };
const gitHub: BridgeData = {
  ...{ past: [], sessions: [], waiting: [], diffs: [] },
  inbox: inboxOf(azurePulls(now)),
  gitHub: gitHubRead(now),
  work: { ...mine, items: mine.items.slice(0, 2) },
  items: { 187: issuePage(now) },
  teammates: [{ id: "anna_atlas", name: "anna_atlas" }],
};

/** The page of an item on GitHub, or in Azure DevOps, whose comments are HTML. */
async function page(on: "github" | "devops", ready: (p: Page) => Promise<unknown> = async () => {}): Promise<Page> {
  const p = await browser.newPage({
    ...{ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce", colorScheme: "dark" },
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await ready(p);
  await p.addInitScript(installBridge, on === "github" ? gitHub : itemData);
  await p.goto(url);
  await windowReady(p);
  await p.keyboard.press("Meta+Shift+d");
  const row = p
    .locator(".kd-list")
    .getByRole("button", { name: on === "github" ? ISSUE.row : story.title, exact: true });
  // ↵ on an item with a session goes to that.
  await row.first().click({ button: "right" });
  await p.getByRole("menuitem", { name: /^Open/ }).first().click();
  await p.getByRole("complementary", { name: "Details" }).waitFor();
  return p;
}

async function markdown(p: Page): Promise<string> {
  await p.keyboard.press("Meta+/");
  const text = await p.locator(".kd-prose-markdown").inputValue();
  await p.keyboard.press("Meta+/");
  return text;
}

/** The words that show as someone's name. */
const named = (p: Page) => p.locator(".kd-prose-named").allInnerTexts();

it.concurrent("takes what you type from the first letter, also while the preview loads", async () => {
  let load = () => {};
  const loads = new Promise<void>((go) => {
    load = go;
  });
  const p = await page("github", (window) =>
    window.route(/Preview-.*\.js/, async (route) => {
      await loads;
      await route.continue();
    }),
  );
  await p.keyboard.press("r");
  await p.keyboard.type("Yes, **both**, @an");
  expect(await p.locator(".kd-prose-loading").inputValue()).toBe("Yes, **both**, @an");
  load();
  // The list for the sign you typed comes too.
  await p.getByRole("option", { name: /anna_atlas/ }).waitFor();
  await p.keyboard.press("Enter");
  expect(await markdown(p)).toBe("Yes, **both**, @anna_atlas");
}, 60_000);

it.concurrent.each([
  ["The order ", "keeps it", "github", "The order keeps it"],
  ["The order ", "keeps it", "devops", "The order keeps it"],
  // A mark alone is an empty heading or point, and an empty line at the end is none.
  ["#", "card", "github", "#card"],
  ["#", "card", "devops", "#card"],
  ["-", "5 degrees", "devops", "-5 degrees"],
  ["# ", "Later", "github", "# Later"],
  ["- ", "Later", "devops", "- Later"],
  ["Now\n", "Later", "devops", "Now\nLater"],
] as const)(
  "keeps the %j you typed last as the preview comes, and goes on with %j on %s",
  async (first, then, on, all) => {
    let load = () => {};
    const loads = new Promise<void>((go) => {
      load = go;
    });
    const p = await page(on, (window) =>
      window.route(/Preview-.*\.js/, async (route) => {
        await loads;
        await route.continue();
      }),
    );
    await p.keyboard.press("r");
    await p.keyboard.type(first);
    load();
    await p.locator(".kd-prose").waitFor();
    await p.keyboard.type(then);
    expect(await markdown(p)).toBe(all);
  },
  60_000,
);

it.concurrent("leaves the focus where you went while the preview loads", async () => {
  let load = () => {};
  const loads = new Promise<void>((go) => {
    load = go;
  });
  const p = await page("github", (window) =>
    window.route(/Preview-.*\.js/, async (route) => {
      await loads;
      await route.continue();
    }),
  );
  await p.keyboard.press("r");
  await p.keyboard.type("Yes");
  await p.keyboard.press("Tab");
  const went = await p.evaluate(() => document.activeElement?.textContent);
  expect(went).not.toBe("");
  load();
  await p.locator(".kd-prose").waitFor();
  expect(await p.evaluate(() => document.activeElement?.textContent)).toBe(went);
}, 60_000);

it.concurrent("is one line until a click or a key goes to it, and again once it is left empty", async () => {
  const p = await page("github");
  const field = p.getByRole("textbox", { name: ISSUE.field });
  await field.click();
  await p.locator(".kd-prose").waitFor();
  expect(await p.evaluate(() => document.activeElement?.className)).toContain("kd-prose");
  // Going to its own switch isn't leaving it.
  await p.getByRole("button", { name: "Markdown", exact: true }).click();
  await p.locator(".kd-prose-markdown").waitFor();
  expect(await p.evaluate(() => document.activeElement?.className)).toBe("kd-prose-markdown");
  await p.keyboard.press("Escape");
  await p.locator(".kd-prose-rest").waitFor();
  expect(await p.getByRole("button", { name: "Markdown", exact: true }).count()).toBe(0);
}, 60_000);

it.concurrent("names someone from the list with the words around it formatted, and in no code", async () => {
  const p = await page("github");
  await p.keyboard.press("r");
  await p.locator(".kd-prose").waitFor();
  await p.keyboard.type("**Thanks** @anna");
  await p.getByRole("option", { name: /anna_atlas/ }).waitFor();
  await p.keyboard.press("Enter");
  await p.keyboard.type("*see* `@anna` and #12");
  expect(await p.getByRole("option").count()).toBe(0);
  expect(await named(p)).toEqual(["@anna_atlas"]);
  // Post stays in sight under what you write.
  const post = await p.getByRole("button", { name: /^Post to #187/ }).boundingBox();
  const foot = await p.locator(".kd-work-foot").boundingBox();
  expect((post?.y ?? 0) + (post?.height ?? 0)).toBeLessThanOrEqual(foot?.y ?? 0);
  // GitHub finds nobody in @anna\\_atlas.
  expect(await markdown(p)).toBe("**Thanks** @anna_atlas *see* `@anna` and #12");
  await p.keyboard.press("Meta+Enter");
  const sheet = p.getByRole("dialog", { name: "Comment on example-labs/atlas #187" });
  expect(await sheet.locator("strong").allInnerTexts()).toEqual(["Thanks"]);
  await p.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
}, 60_000);

it.concurrent("shows a comment in Azure DevOps' own looks, on its sheet as in its field", async () => {
  const p = await page("devops");
  await p.keyboard.press("r");
  await p.locator(".kd-prose").waitFor();
  await p.keyboard.type("Both, **in** this order:");
  await p.keyboard.press("Enter");
  await p.keyboard.type("- @Anna L. first");
  await p.keyboard.press("Enter");
  await p.keyboard.type("then #9052 too");
  expect(await named(p)).toEqual(["@Anna L."]);
  expect(await markdown(p)).toBe("Both, **in** this order:\n- @Anna L. first\n- then #9052 too");
  await p.keyboard.press("Meta+Enter");
  const sheet = p.getByRole("dialog");
  // What a number is comes a moment later.
  await expect.poll(() => sheet.locator("dd li b").allInnerTexts()).toEqual(["@Anna L.", "#9052"]);
  expect(await sheet.locator("dd li").allInnerTexts()).toEqual(["@Anna L. first", "then #9052 too"]);
}, 60_000);

it.concurrent("closes its menu alone on Esc in a sheet", async () => {
  const p = await page("devops");
  await p.keyboard.press("m");
  await p.getByRole("menuitem", { name: /Resolved/ }).click();
  const sheet = p.getByRole("dialog");
  await sheet.getByRole("textbox", { name: "Comment" }).click();
  await sheet.locator(".kd-prose").waitFor();
  await p.keyboard.type("/");
  await p.getByRole("listbox", { name: "Add" }).waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("listbox", { name: "Add" }).waitFor({ state: "detached" });
  await p.keyboard.press("Backspace");
  await p.keyboard.type("Tested, @jo");
  await p.getByRole("option", { name: /Johanna/ }).waitFor();
  await p.keyboard.press("Escape");
  await p.getByRole("option").first().waitFor({ state: "detached" });
  expect(await sheet.locator(".kd-prose").innerText()).toBe("Tested, @jo");
  await p.keyboard.press("Escape");
  await sheet.waitFor({ state: "detached" });
}, 60_000);

it.concurrent("leaves the keys to the page with a comment you only left there, also back from Settings", async () => {
  const p = await page("github");
  await p.keyboard.press("r");
  await p.locator(".kd-prose").waitFor();
  await p.keyboard.type("Half");
  await p.keyboard.press("Meta+0");
  await p.locator(".kd-prose").waitFor({ state: "hidden" });
  await p.keyboard.press("Meta+Shift+d");
  await p.locator(".kd-prose").getByText("Half").waitFor();
  const inField = () => p.evaluate(() => document.activeElement?.closest(".kd-prose") !== null);
  expect(await inField()).toBe(false);
  await p.evaluate(settingsStub);
  await pickMore(p, "Settings");
  await p.locator(".kd-settings-section[aria-current]").press("Escape");
  await p.locator(".kd-prose").getByText("Half").waitFor();
  expect(await inField()).toBe(false);
}, 60_000);
