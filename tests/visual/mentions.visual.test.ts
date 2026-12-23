import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import type { Discussion, Discussions, ItemComment, Work, WorkItemPerson } from "@moonvane/azure-devops/protocol";
import axe from "axe-core";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge, windowReady } from "./bridge.js";
import { failedBuild } from "./devops-data.js";

/**
 * Opens Needs you with the new mentions and a failed build of the DevOps mockups (boards needs-you, needs-you-build) in the built window, screenshots it to
 * dist/screenshots and runs axe over it.
 */
const root = resolve(import.meta.dirname, "..", "..");
const shots = resolve(root, "dist", "screenshots");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let url: string;

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4185, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  url = new URL("index.html", local).href;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
  mkdirSync(shots, { recursive: true });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

const HOUR = 3_600_000;
const now = Date.now();
const you: WorkItemPerson = { name: "Sam N.", you: true };
const anna: WorkItemPerson = { name: "Anna L." };
const jonas: WorkItemPerson = { name: "Jonas B." };
const mikael: WorkItemPerson = { name: "Mikael R." };
const sara: WorkItemPerson = { name: "Sara K." };

const thread = (
  id: number,
  waits: Discussion["waits"],
  title: string,
  said: [author: WorkItemPerson, text: string, hours: number][],
): Discussion => {
  const comments = said.map(
    ([author, text, hours], i): ItemComment => ({
      id: i + 1,
      author,
      text: { format: "markdown", text },
      created: new Date(now - hours * HOUR).toISOString(),
      edited: false,
    }),
  );
  const last = comments.at(-1) as ItemComment;
  return {
    ...{ organization: "shop", project: "Payments", id, type: "User Story", title, comments, waits },
    with: comments.findLast((c) => !c.author.you)?.author ?? you,
    comment: { id: last.id, author: last.author, text: last.text.text, created: last.created },
    url: `https://dev.azure.com/shop/Payments/_workitems/edit/${id}`,
    mention: waits === "you" ? "new" : null,
  };
};

const THREADS = [
  thread(9012, "you", "Retry declined card payments before the order is cancelled", [
    [jonas, "Can the number of tries be a setting? Support will ask for it.", 146],
    [you, "Yes, it is one now.", 144],
    [mikael, "Texts for the email are in the sheet, all three languages.", 98],
    [
      anna,
      "Should the email go out in the customer’s language or in the shop’s? Mikael has the texts in Swedish, Finnish and German.",
      2,
    ],
  ]),
  thread(9052, "you", "Refund webhook writes the first six digits of the card to the log", [
    [you, "The fix is in review.", 5],
    [sara, "Can I clean the logs before your fix is in, or do new lines come after me?", 3],
  ]),
  thread(9055, "you", "Alert on-call when the retry queue stands still", [
    [jonas, "Is 15 minutes right for the alert, or do we get woken for nothing at night?", 25],
  ]),
];

const read = {
  at: new Date(now).toISOString(),
  failures: [],
  error: null,
  signInRefused: false,
  offline: false,
  next: null,
} as const;
const work: Work = { state: "synced", items: [], ...read, failures: [] };
const discussions = (items: Discussion[]): Discussions => ({ state: "synced", items, ...read, failures: [] });

const builds = failedBuild(now);

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)(
  "brings the new mentions to Needs you, and opens their items from there (%s)",
  async (mode, colorScheme) => {
    const window = await browser.newPage({
      ...{ colorScheme, reducedMotion: "reduce", viewport: { width: 1440, height: 900 } },
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    await window.addInitScript(installBridge, {
      past: [],
      decisions: "[]",
      sessions: [],
      waiting: [],
      inbox: { state: "signed-out" },
      work,
      discussions: discussions(THREADS),
      builds,
      diffs: [],
    } satisfies BridgeData);
    await window.goto(url);
    await windowReady(window);
    await window.keyboard.press("Meta+0");
    await window.getByRole("heading", { name: /^Should the email/ }).waitFor();
    await window.addScriptTag({ content: axe.source });
    for (const width of [1440, 900]) {
      await window.setViewportSize({ width, height: 900 });
      await window.screenshot({ path: resolve(shots, `needs-you-mentions-${width}-${mode}.png`) });
    }
    const clean = async () => {
      const results = (await window.evaluate("axe.run(document)")) as axe.AxeResults;
      expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
    };
    await clean();
    // A failed build stands after them.
    for (let i = 0; i < THREADS.length; i++) await window.keyboard.press("j");
    await window.getByRole("heading", { name: "The build failed: a test found card digits in the log" }).waitFor();
    for (const width of [1440, 900]) {
      await window.setViewportSize({ width, height: 900 });
      await window.screenshot({ path: resolve(shots, `needs-you-build-${width}-${mode}.png`) });
    }
    await clean();
    // Skip wraps to the first.
    await window.keyboard.press("s");
    await window.getByRole("heading", { name: /^Should the email/ }).waitFor();
    // ⌘J walks the mentions too, and ↵ opens the item with Threads behind it.
    await window.keyboard.press("Meta+j");
    await window.getByRole("heading", { name: /^Can I clean the logs/ }).waitFor();
    await window.keyboard.press("Enter");
    await window.getByRole("region", { name: "#9052" }).waitFor();
    await window.keyboard.press("Escape");
    await window.getByRole("tab", { name: "Threads, 3", selected: true }).waitFor();
    await window.getByRole("region", { name: /^Refund webhook/ }).waitFor();
    await window.close();
  },
);

describe("Fix in a session", () => {
  const cwd = "/Users/me/work/shop-api";
  const session = { id: "fix", cwd, state: "running" as const, startedAt: now };
  const open = async (starts?: BridgeData["starts"], before = "") => {
    const window = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await window.addInitScript(installBridge, {
      ...{ past: [], decisions: "[]", sessions: [], waiting: [], diffs: [], inbox: { state: "signed-out" } },
      ...{ work, discussions: discussions([]), builds },
      ...(starts && {
        starts,
        said: {
          [starts.id]: [
            {
              ...{ type: "hello", auth: "subscription", threadId: "fix", messages: [] },
              context: { cwd, forkOf: null, sessionId: null },
            },
          ],
        },
      }),
    } satisfies BridgeData);
    await window.goto(url);
    await windowReady(window);
    await window.evaluate(before);
    await window.keyboard.press("Control+0");
    await window.getByRole("button", { name: /^Fix in a session/ }).click();
    return window;
  };

  it("starts at once in the repository's folder, with the cause, the log and the branch", async () => {
    const window = await open(session);
    await window.locator('.kd-session[aria-current="true"]').waitFor();
    const sent = await window.waitForFunction(() => {
      const { heard } = globalThis as unknown as { heard: [string, unknown][] };
      return heard.map(([to, msg]) => to + JSON.stringify(msg)).find((m) => m.includes("Fix the cause Claude found"));
    });
    const message = String(await sent.jsonValue());
    expect(message.startsWith("fix")).toBe(true);
    for (const part of ["card digits in the log", "no log line holds card digits", "feature/9052-mask-logs"])
      expect(message).toContain(part);
    await window.close();
  });

  it("leaves you where you went while the session starts", async () => {
    const window = await open(
      session,
      "const { start } = moonvane; moonvane.start = async (...at) => { await new Promise((r) => { go = r; }); return start(...at); }",
    );
    await window.getByText("Starting a session for the failed build…").waitFor();
    await window.keyboard.press("Control+Shift+D");
    await window.getByRole("region", { name: "DevOps" }).waitFor();
    await window.evaluate("go()");
    await window.locator(".kd-session").waitFor();
    await window.waitForFunction(() =>
      JSON.stringify((globalThis as unknown as { heard: unknown[] }).heard).includes("Fix the cause Claude found"),
    );
    expect(await window.getByRole("region", { name: "DevOps" }).isVisible()).toBe(true);
    expect(await window.getByText("Starting a session for the failed build…").count()).toBe(0);
    await window.close();
  });

  it("fills in New session with why, when the session can't start", async () => {
    const window = await open(session, `moonvane.start = async () => { throw new Error("No room for a session") }`);
    const home = window.getByRole("region", { name: "New session" });
    await home.getByText("No room for a session").waitFor();
    expect(await home.getByRole("textbox").first().inputValue()).toContain("Fix the cause Claude found");
    await window.close();
  });

  it("fills in New session when the repository's folder isn't known", async () => {
    const window = await open();
    await window.getByRole("region", { name: "New session" }).waitFor();
    await window.getByText("Choose folder…").waitFor();
    expect(await window.locator(".kd-session").count()).toBe(0);
    await window.close();
  });
});
