import type { Page } from "playwright-core";
import { expect, it } from "vitest";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { beforeCoordinator, clockAt } from "../../src/renderer/example/coordinator-data.js";
import { withEntries } from "../../src/renderer/example/with-entries.js";
import { browser, builtWindow, url, writesBesideBoards } from "./compare-boards.js";
import { windowReady } from "./window-ready.js";

/** The sessions on your own server beside their boards, part of `npm run compare`. */
builtWindow(4475);

const NOW = clockAt(8, 41);
const MINUTE = 60_000;

/** Two sessions on the server north, one of which asks you something, and one here. `lostAt`: north can't be reached since. */
function onNorth(lostAt?: number): BridgeData {
  const there = (id: string, title: string, repository: string, minutes: number): SessionInfo => {
    const at = NOW - minutes * MINUTE;
    return {
      ...{ id: `server-${id}`, title, cwd: `/var/lib/moonvane/sessions/worktrees/${id}`, state: "running" },
      ...{ startedAt: at, activeAt: at },
      server: { name: "north", repository, ...(lostAt !== undefined && { lostAt }) },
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
    waiting: lostAt === undefined ? [{ sessionId: "server-1", card, since: NOW - 12 * MINUTE }] : [],
    said: {
      ...beforeCoordinator.said,
      "server-1": says({ threadId: "s1", cards: [card] }),
      "server-2": says({ threadId: "s2", busy: true }),
    },
  };
}

async function openWhere(page: Page) {
  await page.getByRole("textbox", { name: "Message Claude" }).fill("Fix the login redirect loop.");
  await page.getByRole("button", { name: /^Continue / }).waitFor();
  await page.getByRole("button", { name: /^Where it runs/ }).click();
  await page.getByRole("menuitem", { name: /^Run in cloud/ }).waitFor();
  await page.mouse.move(0, 0);
}

writesBesideBoards([
  { board: "SV-window", keys: ["Meta+n"], open: openWhere, data: onNorth() },
  { board: "SV-away", keys: ["Meta+n"], open: openWhere, data: onNorth(clockAt(8, 4)) },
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
