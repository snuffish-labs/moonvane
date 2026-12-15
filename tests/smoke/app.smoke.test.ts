import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Starts the built app (`npm run build`, `npm run vc:build`) the way a person does, under a throwaway HOME with a
 * placeholder token: no prompt is sent, so the token is never checked. CI runs it under xvfb.
 */
const root = resolve(import.meta.dirname, "..", "..");
const home = mkdtempSync(join(tmpdir(), "kladler-smoke-"));
let app: ElectronApplication;

beforeAll(async () => {
  mkdirSync(join(home, ".claude"));
  const token = { env: { CLAUDE_CODE_OAUTH_TOKEN: "smoke-test-placeholder-token" } };
  writeFileSync(join(home, ".claude", "settings.api-key.json"), JSON.stringify(token), { mode: 0o600 });
  const project = join(home, "project");
  mkdirSync(project);
  app = await electron.launch({
    args: [root, "--no-sandbox", "--dir", project],
    cwd: root,
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, ".config") },
    timeout: 60_000,
  });
}, 90_000);

afterAll(async () => {
  await app?.close();
});

describe("the built app", () => {
  it("opens one window on vc's page, served from loopback", async () => {
    const page = await app.firstWindow();
    await page.waitForLoadState("domcontentloaded");
    expect(new URL(page.url()).hostname).toBe("127.0.0.1");
    await expect.poll(() => page.locator("#root").count(), { timeout: 30_000 }).toBe(1);
  }, 60_000);

  it("runs vc's session in a utility process of its own", async () => {
    const utilities = await app.evaluate(({ app }) =>
      app
        .getAppMetrics()
        .filter((m) => m.type === "Utility")
        .map((m) => m.name),
    );
    expect(utilities).toContain("vc session");
  });

  it("gives vc's page no Node: no require, no process", async () => {
    const page = await app.firstWindow();
    // A string script: tests typecheck without the DOM lib.
    expect(await page.evaluate("[typeof require, typeof process, typeof module]")).toEqual([
      "undefined",
      "undefined",
      "undefined",
    ]);
  });

  it("gives vc's page its session over a port from main, not a WebSocket, also after a reload", async () => {
    const page = await app.firstWindow();
    const sockets: string[] = [];
    page.on("websocket", (ws) => sockets.push(ws.url()));
    await page.reload();
    await page.waitForLoadState("domcontentloaded");
    // A port of its own: the first thing the session sends any tab is its hello.
    const first = page.evaluate(`new Promise((resolve) => {
      addEventListener("message", (e) => {
        if (e.data?.type !== "kladler:session-port") return;
        e.data.port.onmessage = (m) => resolve(JSON.parse(m.data).type);
      });
      window.kladler.connect();
    })`);
    expect(await first).toBe("hello");
    expect(sockets).toEqual([]);
  });

  it("keeps its profile in ~/.config/kladler, not loose in ~/.config", async () => {
    expect(await app.evaluate(({ app }) => app.getPath("userData"))).toBe(join(home, ".config", "kladler"));
    expect(readdirSync(join(home, ".config"))).toEqual(["kladler"]);
    expect(readdirSync(join(home, ".config", "kladler"))).toContain("Local Storage");
  });

  it("writes a main log and a vc log, and offers Help › Reveal logs", async () => {
    const logs = await app.evaluate(({ app }) => app.getPath("logs"));
    expect(logs).toMatch(/\/\.config\/kladler\/logs$/);
    expect(readFileSync(join(logs, "main.log"), "utf8")).toMatch(/ info Klådler [\d.]+ started /);
    expect(readFileSync(join(logs, "vc.log"), "utf8")).toContain(" info Visual Companion: http://127.0.0.1:");
    const help = await app.evaluate(({ Menu }) =>
      Menu.getApplicationMenu()
        ?.items.find((item) => item.role === "help")
        ?.submenu?.items.map((item) => item.label),
    );
    expect(help).toEqual(["Reveal logs"]);
  });
});
