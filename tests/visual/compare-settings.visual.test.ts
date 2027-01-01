import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ServerAbout } from "@moonvane/core/server-control";
import type { Page } from "playwright-core";
import { describe, expect, it } from "vitest";
import type { ServerState } from "../../src/main/server/server-sessions.js";
import { installBridge } from "../../src/renderer/example/bridge.js";
import { railData } from "../../src/renderer/example/rail-data.js";
import type { Shelves, Template } from "../../src/shared/templates.js";
import { boards, browser, builtWindow, out, url } from "./compare-boards.js";
import { brokenLabels } from "./labels.js";
import { settingsStub, settingsStubOnLogin, showSettings } from "./settings-bridge.js";
import { sideBySide } from "./side-by-side.js";
import { windowReady } from "./window-ready.js";

/** Settings, and the sidebar's row that opens it, beside their boards, part of `npm run compare`. */
builtWindow(4476);

/** The Settings boards, each in the modes the canvas draws it: each opens its section of the Settings page. */
const SETTINGS_BOARDS = [
  { board: "SE-settings", section: "Appearance", mode: "mocha" },
  { board: "SE-settings", section: "Appearance", mode: "latte" },
  { board: "SF-sessions", section: "Sessions", mode: "mocha" },
  { board: "SF-sessions", section: "Sessions", mode: "latte" },
  { board: "SF-keyboard", section: "Keyboard", mode: "mocha" },
  { board: "SF-keyboard", section: "Keyboard", mode: "latte" },
  { board: "SF-search", section: "Appearance", mode: "mocha" },
  { board: "SF-search", section: "Appearance", mode: "latte" },
  { board: "SE-code", section: "Code and diffs", mode: "mocha" },
  { board: "SE-code", section: "Code and diffs", mode: "latte" },
  { board: "F-Set-General", section: "General", mode: "mocha" },
  { board: "Settings", section: "Appearance", mode: "mocha" },
  { board: "Settings", section: "Appearance", mode: "latte" },
  { board: "K-settings", section: "Vim", mode: "mocha" },
  { board: "K-settings", section: "Vim", mode: "latte" },
  // The canvas draws Sessions in Latte only.
  { board: "F-Set-Sessions", section: "Sessions", mode: "latte" },
  { board: "WR-settings", section: "Permissions", mode: "mocha" },
  { board: "WR-settings", section: "Permissions", mode: "latte" },
  { board: "GH-track", section: "Accounts", mode: "mocha" },
  { board: "GH-track", section: "Accounts", mode: "latte" },
  { board: "SE-login", section: "Accounts", mode: "mocha" },
  { board: "SE-login", section: "Accounts", mode: "latte" },
  { board: "SE-servers", section: "Servers and plugins", mode: "mocha" },
  { board: "SE-servers", section: "Servers and plugins", mode: "latte" },
  { board: "LB-settings", section: "Surfaces", mode: "mocha" },
  { board: "LB-settings", section: "Surfaces", mode: "latte" },
  { board: "SV-add", section: "Your server", mode: "mocha" },
  { board: "SV-add", section: "Your server", mode: "latte" },
  { board: "SV-server", section: "Your server", mode: "mocha" },
  { board: "SV-server", section: "Your server", mode: "latte" },
] as const;

const template = (name: string): Template => ({
  ...{ file: `${name}.kdl`, name, when: null, told: true, changed: 0, used: null, problem: null },
});
/** The shelves LB-settings counts: shop-web's three templates, two macros and twelve tokens, and two of your own. */
const SHELVES: Shelves = {
  own: ["two-options", "open-questions"].map(template),
  ownProblem: null,
  projects: [
    {
      ...{ folder: "/Users/you/Projects/shop-web", trusted: true, problems: [] },
      templates: ["late-orders", "order-ships", "slowest-pages"].map(template),
      macros: ["kpi", "note"].map((name) => ({ name, params: [] })),
      tokens: Array.from({ length: 12 }, (_, i) => ({ name: `tone-${i + 1}`, value: "mauve" })),
    },
  ],
};
const shelvesStub = `window.moonvane.templates.list = async () => (${JSON.stringify(SHELVES)})`;

/** Where the boards of the scrolled page stand: how far into which group, and the row under the pointer. */
const SCROLLED: Record<string, { name: string; passed: number; hovered: string }> = {
  "SF-sessions": { name: "Handoffs between phases", passed: 14, hovered: "Dollars per day" },
  "SF-keyboard": { name: "Needs you", passed: 76, hovered: "Keyboard" },
};

const DAY = 24 * 60 * 60_000;
/** A server that MoonVane reaches, for SV-server. */
const NORTH: ServerState = {
  ...{ address: "sam@north.example.com", name: "north", reached: true, paused: false, lost: null },
  since: Date.now() - 6.5 * DAY,
  repositories: ["acme/shop-web", "acme/api"].map((name) => ({ name, place: `github.com/${name}` })),
  sessions: [
    { id: "server-1", state: "needs-you", repository: "acme/shop-web", onlyHere: { commits: 1, files: 0 } },
    { id: "server-2", state: "working", repository: "acme/shop-web", onlyHere: { commits: 0, files: 0 } },
    { id: "server-3", state: "done", repository: "acme/api", onlyHere: { commits: 0, files: 0 } },
  ],
};
const ABOUT: ServerAbout = {
  accounts: {
    claude: { state: "in", as: "the max plan" },
    github: { state: "in", as: "sam" },
    azure: { state: "out" },
    commits: { state: "in", as: "sam@example.com" },
  },
  version: { mine: "0.41", newest: "0.42" },
  restarts: 0,
};
const northStub = `Object.assign(window.moonvane.settings.ownServer, {
  onChange: (fn) => { fn(${JSON.stringify(NORTH)}); return () => {}; },
  ask: async () => ({ started: null, about: ${JSON.stringify(ABOUT)} }),
})`;
/** SV-server is as tall as its page, so that every group of it shows. */
const TALL: Partial<Record<string, number>> = { "SV-server": 1440 };

/** What main says for a board that isn't as the others. */
const STUBS: Partial<Record<string, string[]>> = {
  "SE-login": [settingsStubOnLogin, shelvesStub],
  "SV-server": [settingsStub, northStub],
};

/** Scrolls or searches the page as its board draws it. */
async function arrange(page: Page, board: string): Promise<void> {
  if (board === "SF-search") await page.getByRole("searchbox", { name: "Search settings" }).fill("size");
  if (board === "SV-server") await page.getByText("MoonVane 0.41").waitFor();
  if (board === "LB-settings") await page.getByText("5 templates, 2 macros and 12 tokens").waitFor();
  const group = SCROLLED[board];
  if (!group) return;
  await page.locator(".kd-settings-to-group", { hasText: group.name }).click();
  await page.locator(".kd-settings-main").evaluate((el, by) => el.scrollBy(0, by), group.passed);
  await page.locator(".kd-settings").getByText(group.hovered, { exact: true }).first().hover();
}

describe("the Settings boards beside the build", () => {
  it.each(SETTINGS_BOARDS)(
    "writes $board beside its board",
    async ({ board, section, mode }) => {
      const page = await browser.newPage({
        viewport: { width: 1440, height: TALL[board] ?? 900 },
        colorScheme: mode === "mocha" ? "dark" : "light",
        reducedMotion: "reduce",
        userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
      });
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await showSettings(page, url, section, STUBS[board] ?? [settingsStub, shelvesStub]);
      if (board === "SE-login") await page.getByText("5 connectors").waitFor();
      if (board === "SE-servers") {
        const line = "claude mcp add --transport http linear https://mcp.linear.app/mcp";
        await page.getByRole("textbox", { name: "Add an MCP server" }).fill(line);
        await page.getByText("commit-commands", { exact: true }).waitFor();
      }
      await arrange(page, board);
      if (section === "Code and diffs") await page.locator(".kd-settings-code .kd-code").first().waitFor();
      if (board === "WR-settings") {
        await page.getByRole("button", { name: "Edit gh api graphql *" }).click();
        await page.getByRole("textbox", { name: "Change gh api graphql *" }).waitFor();
      }
      if (board === "GH-track") {
        const find = page.getByRole("combobox", { name: "Find a repository to track" });
        await find.waitFor();
        const groups = page.getByRole("group", { name: "Accounts" });
        await groups.getByRole("button", { name: "GitHub", exact: true }).click();
        await find.fill("map");
      }
      expect(await brokenLabels(page)).toEqual([]);
      // The guide pictures the build alone (scripts/docs-screenshots.ts).
      const build = await page.screenshot({ path: resolve(out, "build", `${board}-${mode}.png`) });
      const render = readFileSync(resolve(boards, `${board}-${mode}.png`));
      await sideBySide(page, `${board} · ${mode}`, render, build, resolve(out, `${board}-${mode}.png`));
      await page.close();
      expect(errors).toEqual([]);
    },
    60_000,
  );
});

it("says in Settings' list how each part of your server is, also after that changes", async () => {
  const userAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, userAgent });
  const changes = `window.moonvane.settings.ownServer.onChange = (fn) => {
    const north = ${JSON.stringify(NORTH)};
    fn(north);
    window.pauses = () => fn({ ...north, paused: true });
    return () => {};
  }`;
  await showSettings(page, url, "Your server", [settingsStub, northStub, changes]);
  await page.getByText("MoonVane 0.41").waitFor();
  const says = () => page.getByRole("group", { name: "Your server" }).getByRole("button").allTextContents();
  expect(await says()).toEqual([
    ...["Connection reached", "Sessions 1 needs you", "Accounts 2 of 3"],
    ...["Repositories 2", "Logs nothing wrong", "Version 0.42 ready"],
  ]);
  await page.evaluate("window.pauses()");
  await expect.poll(says).toContain("Connection paused");
  await page.close();
});

describe("the sidebar's Settings entry beside its board", () => {
  it.each(["mocha", "latte"] as const)("writes SE-entry in %s", async (mode) => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme: mode === "mocha" ? "dark" : "light",
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await page.addInitScript(installBridge, railData(10));
    await page.goto(url);
    await windowReady(page);
    await page.keyboard.press("Meta+3");
    await page.locator('.kd-session[aria-current="true"]').waitFor();
    const build = await page.screenshot();
    const render = readFileSync(resolve(boards, `SE-entry-${mode}.png`));
    await sideBySide(page, `SE-entry · ${mode}`, render, build, resolve(out, `SE-entry-${mode}.png`));
    await page.close();
  });
});
