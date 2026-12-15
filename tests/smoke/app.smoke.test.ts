import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type ElectronApplication, _electron as electron } from "playwright-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * Starts the built app (`npm run build`, `npm run vc:build`) the way a person does, under a throwaway HOME with a
 * placeholder token: no prompt is sent, so the token is never checked. CI runs it under xvfb.
 */
const root = resolve(import.meta.dirname, "..", "..");
let app: ElectronApplication;

beforeAll(async () => {
  const home = mkdtempSync(join(tmpdir(), "kladler-smoke-"));
  mkdirSync(join(home, ".claude"));
  const token = { env: { CLAUDE_CODE_OAUTH_TOKEN: "smoke-test-placeholder-token" } };
  writeFileSync(join(home, ".claude", "settings.api-key.json"), JSON.stringify(token), { mode: 0o600 });
  const project = join(home, "project");
  mkdirSync(project);
  app = await electron.launch({
    args: [root, "--no-sandbox", "--dir", project],
    cwd: root,
    env: { ...process.env, HOME: home },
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

  it("gives vc's page no Node: no require, no process", async () => {
    const page = await app.firstWindow();
    // A string script: tests typecheck without the DOM lib.
    expect(await page.evaluate("[typeof require, typeof process, typeof module]")).toEqual([
      "undefined",
      "undefined",
      "undefined",
    ]);
  });
});
