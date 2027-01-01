import { SAID_FLAG } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import type { Page } from "playwright-core";
import { expect, it } from "vitest";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { cartHello } from "../../src/renderer/example/cart.js";
import { cloudFolder } from "../../src/renderer/example/cloud-csv-data.js";
import { beforeCoordinator, clockAt } from "../../src/renderer/example/coordinator-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { onGitHub } from "../../src/shared/place.js";
import { browser, builtWindow, url, writesBesideBoards } from "./compare-boards.js";
import { windowReady } from "./window-ready.js";

/** The sessions on your own server beside their boards, part of `npm run compare`. */
builtWindow(4475);

const NOW = clockAt(8, 41);
const MINUTE = 60_000;
const WEB = onGitHub("acme", "shop-web");

/** Two sessions on the server north, one of which asks you something, and one here. `lostAt`: north can't be reached since. */
function onNorth(lostAt?: number): BridgeData {
  const there = (id: string, title: string, repository: string, minutes: number): SessionInfo => {
    const at = NOW - minutes * MINUTE;
    return {
      ...{ id: `server-${id}`, title, cwd: `/var/lib/moonvane/sessions/worktrees/${id}`, state: "running" },
      ...{ startedAt: at, activeAt: at },
      server: { name: "north", repository, comesHome: true as const, ...(lostAt !== undefined && { lostAt }) },
    };
  };
  const [here] = beforeCoordinator.said?.["1"] ?? [];
  const says = (more: object) => [{ ...(here as object), ...more }];
  const card = { id: "a", kind: "approval" as const, tool: "Bash", detail: "npm test", rule: null };
  return {
    ...beforeCoordinator,
    sessions: [
      there("1", "Fix the cart total", "acme/shop-web", 12),
      there("2", "Add order export", "acme/api", 4),
      ...(beforeCoordinator.sessions ?? []),
    ],
    ownServer: {
      ...{ address: "sam@north.example.com", name: "north", reached: true, paused: false, since: NOW, sessions: [] },
      limits: { atOnce: 3, hours: 8, plan: 80 },
      trusted: [],
      lost: lostAt === undefined ? null : { since: lostAt, why: "Connection timed out" },
      repositories: [{ name: "acme/shop-web", place: WEB.id }],
    },
    folder: {
      ...cloudFolder,
      repository: WEB,
      cloud: { repository: "acme/shop-web", from: { branch: "main", ahead: 2 } },
    },
    waiting: lostAt === undefined ? [{ sessionId: "server-1", card, since: NOW - 12 * MINUTE }] : [],
    said: {
      ...beforeCoordinator.said,
      "server-1": says({ threadId: "s1", cards: [card] }),
      "server-2": says({ threadId: "s2", busy: true }),
    },
  };
}

/** Fix the cart total is done on north, or came home from there since. */
function doneThere(isHome: boolean): BridgeData {
  const all = onNorth();
  const [its, ...others] = all.sessions ?? [];
  const work = { commits: 2, files: 3 };
  const cart = cartHello(NOW - 4 * MINUTE, false);
  const here = {
    cwd: "/Users/me/Library/worktrees/shop-web-1a2b3c4d/cart-total",
    worktreeOf: { checkout: "/Users/me/code/shop-web", folder: "/Users/me/code/shop-web" },
    branch: { name: "cart-total", pushed: false },
    server: undefined,
  };
  const server = { name: "north", repository: "acme/shop-web", onlyHere: work, comesHome: true as const };
  const line: UIMessage = {
    ...{ id: "home", role: "user", parts: [{ type: "text", content: "This session moved from the server north." }] },
    metadata: { [SAID_FLAG]: { who: "moonvane", label: "home", home: { at: clockAt(8, 41), from: "north", ...work } } },
  };
  return {
    ...all,
    sessions: [{ ...its, ...(isHome ? here : { server }) } as SessionInfo, ...others],
    waiting: [],
    said: { ...all.said, "server-1": [{ ...cart, messages: [...cart.messages, ...(isHome ? [line] : [])] }] },
  };
}

const openCart = async (page: Page) => {
  await page.getByText("Fix the cart total").first().click();
  await page.getByText("Accounting reads the VAT per line.").waitFor();
};

async function openPlace(page: Page) {
  await openCart(page);
  await page.getByRole("button", { name: "Where it runs: north · acme/shop-web" }).click();
  await page.getByRole("menuitem", { name: "On this Mac" }).hover();
}

async function openHome(page: Page) {
  await openCart(page);
  await page.getByText("Came home from north at 08:41").waitFor();
  await page.mouse.move(0, 0);
}

async function openWhere(page: Page) {
  await page.getByRole("textbox", { name: "Message Claude" }).fill("Fix the login redirect loop.");
  await page.getByRole("button", { name: /^Continue / }).waitFor();
  await page.getByRole("button", { name: /^Where it runs/ }).click();
  await page.getByRole("menuitem", { name: /^Run in cloud/ }).waitFor();
  await page.mouse.move(0, 0);
}

/** A session from shop-web, whose main has two commits that GitHub lacks, picked to run on north. */
async function pickNorth(page: Page) {
  await page.getByRole("textbox", { name: "Message Claude" }).fill("Add a CSV export to the report list.");
  await page.getByRole("button", { name: /^Where it runs/ }).click();
  await page.getByRole("menuitem", { name: /^Run on north/ }).waitFor();
  await page.keyboard.press("4");
  await page.getByText(/^north brings its clone of acme\/shop-web up to date/).waitFor();
  await page.mouse.move(0, 0);
  await page.getByRole("button", { name: /^Continue / }).waitFor();
}

writesBesideBoards([
  { board: "SV-window", keys: ["Meta+n"], open: openWhere, data: onNorth() },
  { board: "SV-away", keys: ["Meta+n"], open: openWhere, data: onNorth(clockAt(8, 4)) },
  { board: "SV-run", keys: ["Meta+n"], open: pickNorth, data: onNorth() },
  { board: "SV-bring", keys: [], open: openPlace, data: doneThere(false) },
  { board: "SV-came", keys: [], open: openHome, data: doneThere(true) },
]);

it("says whole since when the server can't be reached, also in a sidebar of the usual width", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: "en-GB" });
  await page.clock.install({ time: NOW });
  await page.addInitScript(installBridge, withEntries(onNorth(clockAt(8, 4))));
  await page.goto(url);
  await windowReady(page);
  const status = page.locator(".kd-session-status", { hasText: "Can't reach north · from 08:04" });
  expect(await status.evaluateAll((all) => all.map((one) => one.scrollWidth > one.clientWidth))).toEqual([
    false,
    false,
  ]);
  await page.close();
}, 60_000);

it("asks before it brings home a session where Claude works, and says it when that failed", async () => {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: "en-GB" });
  await page.clock.install({ time: NOW });
  const data = onNorth();
  const said = { ...data.said, "server-2": [cartHello(NOW - 4 * MINUTE, true)] };
  await page.addInitScript(installBridge, withEntries({ ...data, said }));
  await page.goto(url);
  await windowReady(page);
  await page.getByText("Add order export").first().click();
  await page.getByRole("button", { name: "Where it runs: north · acme/api" }).click();
  await page.getByRole("menuitem", { name: "On this computer" }).waitFor();
  await page.keyboard.press("2");
  await page.getByText("Bring it home anyway? Claude goes on here.").waitFor();
  await page.getByRole("button", { name: /^Stop and bring home/ }).click();
  await page.getByText("Couldn't bring Add order export home").first().waitFor();
  await page.close();
}, 60_000);
