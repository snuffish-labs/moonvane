import { resolve } from "node:path";
import axe from "axe-core";
import { type Browser, chromium, type Page } from "playwright-core";
import { preview } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SessionInfo } from "../../src/main/sessions/sessions.js";
import { type BridgeData, installBridge } from "../../src/renderer/example/bridge.js";
import { contextOf } from "../../src/renderer/example/context-data.js";
import type { PastSession } from "../../src/shared/ipc.js";
import { windowReady } from "./window-ready.js";

/**
 * Runs axe-core over surfaces not yet covered by window/settings/gallery visual tests:
 * panel.html, FeedbackView, HandoffSheet, PlanPane, and the <960px sidebar rail.
 */
const root = resolve(import.meta.dirname, "..", "..");
let server: Awaited<ReturnType<typeof preview>>;
let browser: Browser;
let baseUrl: string;

const now = Date.now();
// 1x1 transparent PNG data URL for FeedbackView's frozen-window screenshot.
const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const past: PastSession[] = [
  {
    sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21",
    title: "Checkout rewrite",
    cwd: "/Users/me/work/shop-web",
    lastModified: now - 3_600_000,
    gitBranch: "main",
    screens: 0,
    decisions: 0,
    repository: "/Users/me/work/shop-web",
    place: null,
  },
];

const sessions: SessionInfo[] = [
  {
    id: "1",
    title: "Checkout rewrite",
    cwd: "/Users/me/work/shop-web",
    state: "running",
    startedAt: now - 3_600_000,
  },
  {
    id: "2",
    title: "Tidy dotfiles",
    cwd: "/Users/me/dotfiles",
    state: "running",
    startedAt: now - 7_200_000,
  },
];

const planHello = {
  type: "hello",
  context: { cwd: "/Users/me/work/shop-web", forkOf: null, sessionId: null },
  auth: "subscription",
  threadId: "phase-2",
  messages: [
    { id: "u1", role: "user", parts: [{ type: "text", content: "Do phase 2 of docs/plan.md." }] },
    { id: "m1", role: "assistant", parts: [{ type: "text", content: "Phase 2 is done." }] },
  ],
  cards: [],
  openScreens: [],
  busy: false,
  handover: null,
  stopped: false,
  settings: {
    model: null,
    effort: "high",
    mode: "default",
    models: [{ value: "default", displayName: "Opus 5.5", description: "", resolvedModel: null, efforts: ["high"] }],
  },
  usage: {
    model: "claude-opus-5-5",
    context: contextOf(612_000),
    costUsd: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    turns: 1,
    lastTurnMs: null,
    rateLimits: [],
  },
};

const planData: BridgeData = {
  past,
  sessions,
  waiting: [],
  inbox: { state: "signed-out" },
  diffs: [],
  said: { "1": [planHello] },
  plans: {
    "1": {
      file: "docs/plan.md",
      path: "/Users/me/work/shop-web/docs/plan.md",
      title: "Checkout rewrite",
      phases: ["Map the cart", "Payment service", "Checkout UI"].map((name, i) => ({
        number: i + 1,
        name,
        done: i < 2,
      })),
      current: 2,
      handoffs: [{ number: 1, file: "/Users/me/work/shop-web/docs/handoffs/1-to-2.md", tokens: 318_000 }],
      error: null,
    },
  },
  phasesDone: {
    "1": {
      phase: 2,
      name: "Payment service",
      plan: null,
      file: "docs/plan.md",
      ticked: true,
      tests: { command: "npm test", result: "passed", count: 212, at: now - 60_000 },
      uncommitted: 0,
      pull: null,
      tokens: 612_000,
    },
  },
  handoff: {
    file: "/Users/me/work/shop-web/docs/handoffs/2-to-3.md",
    title: "Checkout rewrite",
    from: 2,
    to: 3,
    outline: {
      goal: "Rewrite checkout as three steps.",
      done: "Added idempotency keys to PaymentGateway.",
      decisions: ["Kept Stripe behind PaymentGateway."],
      didntWork: [],
      next: ["Build the Checkout UI step."],
      readFirst: ["src/payments/gateway.ts"],
      questions: [],
    },
    checks: {
      branch: "checkout/payments",
      commit: "a41c9e2",
      uncommitted: 0,
      tokens: 612_000,
      tests: { command: "npm test", result: "passed", count: 212, at: now - 60_000 },
      pull: null,
    },
  },
};

async function runAxe(page: Page, label: string): Promise<string[]> {
  await page.addScriptTag({ content: axe.source });
  // A string script: tests typecheck without the DOM lib's window.axe.
  const results = (await page.evaluate("axe.run(document)")) as axe.AxeResults;
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .flatMap((v) =>
      v.nodes.map((n) => `${label}: ${v.id} (${v.impact}): ${n.target.join(" ")} ${n.failureSummary ?? ""}`),
    );
}

beforeAll(async () => {
  server = await preview({
    configFile: resolve(root, "vite.renderer.config.ts"),
    preview: { port: 4177, strictPort: false },
  });
  const local = server.resolvedUrls?.local[0];
  if (!local) throw new Error("vite preview printed no local URL");
  baseUrl = local;
  browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await new Promise<void>((done, fail) => (server ? server.httpServer.close((e) => (e ? fail(e) : done())) : done()));
});

describe.each([
  ["mocha", "dark"],
  ["latte", "light"],
] as const)("additional axe-core coverage in %s", (_mode, colorScheme) => {
  it("passes axe-core on panel.html", async () => {
    const page = await browser.newPage({
      viewport: { width: 420, height: 520 },
      colorScheme,
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const data: BridgeData = {
      past,
      sessions,
      waiting: [
        {
          sessionId: "1",
          since: now - 30_000,
          card: {
            id: "a1",
            kind: "approval",
            tool: "Bash",
            detail: "npm test",
            rule: "Bash(npm test)",
          },
        },
      ],
      inbox: { state: "signed-out" },
      diffs: [],
    };
    await page.addInitScript(installBridge, data);
    await page.goto(new URL("panel.html", baseUrl).href);
    await page.evaluate("document.fonts.ready");
    await page.getByRole("region", { name: "Approve Bash?" }).waitFor();
    const issues = await runAxe(page, "panel.html");
    await page.close();
    expect(errors).toEqual([]);
    expect(issues).toEqual([]);
  }, 60_000);

  it("passes axe-core on PlanPane, HandoffSheet, FeedbackView, and <960px rail", async () => {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      colorScheme,
      reducedMotion: "reduce",
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(installBridge, { ...planData, feedbackShot: TINY_PNG });
    await page.goto(new URL("index.html", baseUrl).href);
    await windowReady(page);
    const issues: string[] = [];

    // 1. PlanPane
    await page.keyboard.press("Meta+1");
    await page.getByText("Checkout rewrite").first().waitFor();
    await page.getByText("Payment service").first().waitFor();
    issues.push(...(await runAxe(page, "PlanPane")));

    // What fills the context
    await page.getByRole("button", { name: /^Context / }).click();
    await page.getByText("Shares are estimates").waitFor();
    issues.push(...(await runAxe(page, "ContextDetails")));
    await page.keyboard.press("Escape");
    await page.getByText("Shares are estimates").waitFor({ state: "detached" });

    // 2. HandoffSheet
    await page.keyboard.press("Meta+Shift+h");
    await page.getByRole("dialog", { name: /Hand off/ }).waitFor();
    issues.push(...(await runAxe(page, "HandoffSheet")));
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: /Hand off/ }).waitFor({ state: "detached" });

    // 3. FeedbackView
    await page.evaluate("window.moonvane.feedback.ask()");
    await page.getByRole("dialog", { name: "Send feedback" }).waitFor();
    issues.push(...(await runAxe(page, "FeedbackView")));
    await page.getByRole("button", { name: /^Cancel/ }).click();
    await page.getByRole("dialog", { name: "Send feedback" }).waitFor({ state: "detached" });

    // 4. <960px rail
    await page.setViewportSize({ width: 900, height: 680 });
    await page.evaluate("document.fonts.ready");
    issues.push(...(await runAxe(page, "<960px rail")));

    await page.close();
    expect(errors).toEqual([]);
    expect(issues).toEqual([]);
  }, 60_000);
});
