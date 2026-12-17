import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { extname, join, normalize, sep } from "node:path";
import type { Page } from "playwright-core";
import { MIME_TYPES } from "../../src/server/http/files.js";
import { connectTab, type TabPort } from "../../src/server/host-port.js";
import type { Hub } from "../../src/server/session/hub.js";

/** Klådler's page (`npm run build` at the repository root), which shows vc's session view with Klådler's chat and cards. */
export const PAGE = join(import.meta.dirname, "..", "..", "..", "..", "dist", "renderer");

/**
 * Serves Klådler's page build on a loopback port of its own, as main serves it on `app://kladler` in the window. The
 * page's origin is the one vc's AppServer lets frame screens and Live.
 */
export async function servePage(dir = PAGE): Promise<{ origin: string; close: () => Promise<void> }> {
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://page").pathname;
    const file = normalize(join(dir, path === "/" ? "index.html" : path));
    if (!file.startsWith(dir + sep)) return void res.writeHead(404).end();
    try {
      const body = readFileSync(file);
      res.writeHead(200, { "Content-Type": MIME_TYPES[extname(file)] ?? "application/octet-stream" }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/**
 * Klådler's preload in a plain browser: `kladler.connect()` hands the page a port whose other end is a tab of the Hub,
 * as main's session port does (`connectTab`), carried over a Playwright binding instead of Electron's IPC.
 */
export async function bridgeSession(page: Page, hub: Hub): Promise<void> {
  // One tab per connect(): a reload connects again, and the earlier tab closes.
  let current: { message: (text: string) => void; close: () => void } | null = null;
  await page.exposeBinding("__kladlerToHub", (_source, text: string) => current?.message(text));
  await page.exposeBinding("__kladlerConnect", () => {
    current?.close();
    let onMessage: (e: { data: unknown }) => void = () => {};
    let onClose: () => void = () => {};
    const tab: TabPort = {
      // A message the Hub sends while the test closes the page has nowhere to go.
      postMessage: (text) => void page.evaluate(`window.__kladlerPort?.postMessage(${JSON.stringify(text)})`).catch(() => {}),
      on: ((event: "message" | "close", fn: never) => {
        if (event === "message") onMessage = fn;
        else onClose = fn;
      }) as TabPort["on"],
      start() {},
    };
    connectTab(hub, tab);
    current = { message: (text) => onMessage({ data: text }), close: () => onClose() };
  });
  await page.addInitScript(`window.kladler = {
    connect() {
      const channel = new MessageChannel();
      window.__kladlerPort = channel.port1;
      channel.port1.onmessage = (e) => window.__kladlerToHub(e.data);
      window.__kladlerConnect().then(() => window.postMessage({ type: "kladler:session-port", port: channel.port2 }, location.origin, [channel.port2]));
    },
    // Main's one session, which is the Hub's; vc's tests start no others.
    sessions(fn) { fn([{ id: "1", cwd: ${JSON.stringify(hub.context.cwd)}, state: "running", startedAt: Date.now() }]); return () => {}; },
    // Main's workspaces: the one session in a row of its own.
    workspaces: {
      on(fn) { fn([{ id: "w1", root: { kind: "pane", id: "p1", tabs: ["1"], active: "1" }, focus: "1" }]); return () => {}; },
      activate: async () => {},
    },
    // The New session sheet: its one recent folder is the Hub's, and "starting" it gives back the Hub's session.
    recentFolders: async () => [{ path: ${JSON.stringify(hub.context.cwd)}, name: "project", lastUsed: Date.now(), sessions: 1 }],
    setupChecks: async () => [],
    openAt: async () => "last",
    pickFolder: async () => null,
    claudeDefaultMode: async () => null,
    claudeDefaultModel: async () => "Opus 5.5 · high",
    start: async () => "1",
    // The Review tab's diff from main and its review point.
    review: { diff: async () => [], reviewed: async () => undefined },
    // Main's Needs you queue across sessions; vc's tests answer cards in the session's own chat.
    needsYou: { onQueue(fn) { fn([], []); return () => {}; }, answer: async () => false, hold: async () => null, undo: async () => false, next: async () => null, onJump() { return () => {}; }, onChime() { return () => {}; }, onEarlier(fn) { fn([]); return () => {}; } },
    // Main's plan runs: the Hub's session runs no plan's phase.
    plan: { watch(_id, fn) { fn(null); return () => {}; }, onPhaseDone(_id, fn) { fn(null); return () => {}; }, onPhaseNext() { return () => {}; } },
    // The usage meters' warning level from Settings, and the popover's spend by day.
    onUsageWarning(fn) { fn(80); return () => {}; },
    // Settings › Sessions' Suggest a handoff at; the Hub's session runs no plan, so the meter never shows it.
    onHandoffAt(fn) { fn(60); return () => {}; },
    // The working spinner from Settings.
    onWorkingSpinner(fn) { fn("twinkle"); return () => {}; },
    // Settings › Vim, at its defaults.
    onVimKeys(fn) { fn({ vimKeys: true, modeChip: true, leaveField: "esc", leaderPause: 400, hintLetters: "home-row", listWrap: false, hlPanes: "after-space", keys: { leader: "Space", hints: "f", command: ":" } }); return () => {}; },
    pulls: { onChange(fn) { fn({ state: "signed-out" }); return () => {}; }, onComments(fn) { fn([]); return () => {}; }, diff: async () => [], lines: async () => [], threads: async () => [] },
    spendByDay: async () => [],
    // Help › Send feedback is main's menu; vc's tests never open it.
    feedback: { onOpen() { return () => {}; }, send: async () => { throw new Error("vc's tests send no feedback"); }, ask() {} },
  };`);
}
