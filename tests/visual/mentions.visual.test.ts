import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type BridgeData, installBridge, windowReady, withEntries } from "./bridge.js";
import { failedBuild } from "./devops-data.js";
import { discussions, THREADS, work } from "./thread-data.js";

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

const now = Date.now();
const MENTIONS = THREADS.filter((t) => t.waits === "you");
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
    await window.addInitScript(
      installBridge,
      withEntries({
        past: [],
        decisions: "[]",
        sessions: [],
        waiting: [],
        inbox: { state: "signed-out" },
        work,
        discussions: discussions(MENTIONS),
        builds,
        diffs: [],
      }),
    );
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
    for (let i = 0; i < MENTIONS.length; i++) await window.keyboard.press("j");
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

it.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("opens a push and a comment as cards, under headings of their own (%s)", async (mode, colorScheme) => {
  const ago = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
  const review = { cwd: "/Users/me/pull-clones/shop/web", state: "running" as const, startedAt: now };
  const comment = { organization: "shop", repositoryId: "r1", pull: 1507, title: "Show why a refund failed" };
  const window = await browser.newPage({
    ...{ colorScheme, reducedMotion: "reduce", viewport: { width: 1440, height: 900 } },
    userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
  });
  await window.addInitScript(
    installBridge,
    withEntries({
      ...{ past: [], decisions: "[]", diffs: [], inbox: { state: "signed-out" } },
      sessions: [
        {
          ...{ id: "1", ...review, title: "!1482 Retry failed card payments" },
          push: { iteration: 3, answered: 2, threads: 4, by: "Anna L.", at: ago(12) },
        },
        {
          ...{ id: "2", ...review, title: "!1490 Group the notification settings" },
          push: { iteration: 2, answered: null, threads: 0, by: null, at: null },
        },
      ],
      waiting: [
        {
          ...{ sessionId: "1", since: now - 60_000 },
          card: { id: "a1", kind: "approval", tool: "Bash", detail: "npm test", rule: null },
        },
      ],
      comments: [
        {
          ...{ ...comment, thread: 4, comment: 1, author: "Jonas B.", published: ago(5) },
          ...{ path: "src/refunds/RefundTable.tsx", line: 48 },
          text: "Can this say which provider refused it? Support asks for that every time.",
        },
      ],
    }),
  );
  await window.goto(url);
  await windowReady(window);
  await window.keyboard.press("Meta+0");
  await window.addScriptTag({ content: axe.source });
  const cards = [
    ["push", "Your reviews", "Push 3 answers 2 of 4 threads"],
    ["push-old", "Your reviews", "Push 2 came, and Claude couldn't read it"],
    ["comment", "Your pull requests", /^Can this say which provider/],
  ] as const;
  for (const [shot, under, says] of cards) {
    await window.keyboard.press("Meta+j");
    await window.getByRole("region", { name: under }).getByRole("heading", { name: says }).waitFor();
    for (const width of [1440, 900]) {
      await window.setViewportSize({ width, height: 900 });
      await window.screenshot({ path: resolve(shots, `needs-you-${shot}-${width}-${mode}.png`) });
    }
    const results = (await window.evaluate("axe.run(document)")) as axe.AxeResults;
    expect(results.violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  }
  await window.close();
});

describe("Fix in a session", () => {
  const cwd = "/Users/me/work/shop-api";
  const session = { id: "fix", cwd, state: "running" as const, startedAt: now };
  const open = async (starts?: BridgeData["starts"], before = "") => {
    const window = await browser.newPage({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    await window.addInitScript(
      installBridge,
      withEntries({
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
      }),
    );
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

  it("starts in a new worktree where the project always does", async () => {
    const window = await open(
      session,
      `const { start, folderAt } = moonvane, none = { names: [], more: 0 };
      moonvane.folderAt = async (at) => ({ ...(await folderAt(at)), worktree: { always: true, beside: [], brings: none, misses: none } });
      moonvane.start = async (...at) => { asked = at; return start(...at); }`,
    );
    await window.locator('.kd-session[aria-current="true"]').waitFor();
    // Its branch is named after what the session is told.
    expect(await window.evaluate("asked.at(-1)")).toMatch(/^The build on .+ failed\./);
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
