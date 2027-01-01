import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseAndValidateSurface } from "@moonvane/dsl";
import type { FrameLocator, Page } from "playwright-core";
import { afterEach, expect } from "vitest";
import { DISABLE_FEEDBACK_ISSUE_ENV } from "../../src/main/feedback/feedback-issue.js";

/** What the smoke tests share: a throwaway home to start the built app in, and a way to open a surface in it. */

// Disable issue filing and strip GitHub CLI / keyring env so local smoke runs never read OS-keyring gh auth or file live issues.
const {
  GH_TOKEN: _gh,
  GITHUB_TOKEN: _github,
  GH_CONFIG_DIR: _ghConfig,
  DBUS_SESSION_BUS_ADDRESS: _dbus,
  ...outside
} = process.env;

export const isMac = process.platform === "darwin";

/** A home folder with a placeholder token: no prompt is sent, so the token is never checked. */
export function smokeHome(): { home: string; env: Record<string, string>; profileDir: string } {
  const home = mkdtempSync(join(tmpdir(), "kladler-smoke-"));
  mkdirSync(join(home, ".claude"));
  const token = { env: { CLAUDE_CODE_OAUTH_TOKEN: "smoke-test-placeholder-token" } };
  writeFileSync(join(home, ".claude", "settings.api-key.json"), JSON.stringify(token), { mode: 0o600 });
  const env = {
    // A proxy named in the environment would catch what the window sends, and hide a leak.
    ...Object.fromEntries(
      Object.entries(outside).flatMap(([name, value]) => (value && !/_proxy$/i.test(name) ? [[name, value]] : [])),
    ),
    HOME: home,
    // macOS finds the home folder without HOME, so Electron would open the user's real profile.
    CFFIXED_USER_HOME: home,
    XDG_CONFIG_HOME: join(home, ".config"),
    XDG_DATA_HOME: join(home, ".local", "share"),
    [DISABLE_FEEDBACK_ISSUE_ENV]: "1",
  };
  const profileDir = isMac
    ? join(home, "Library", "Application Support", "MoonVane")
    : join(home, ".config", "moonvane");
  // Most of these failures come once in hundreds of runs, and only in CI, so each has to say what it can by itself.
  afterEach(({ task }) => {
    if (task.result?.state === "fail") console.error(left(profileDir));
  });
  return { home, env, profileDir };
}

/** What MoonVane last logged and kept about its processes, and which run: one that hangs shows by its state and time. */
function left(profileDir: string): string {
  const files = [join("logs", "main.log"), "session-processes.json", "left-hosts.json"].map((name) => {
    const file = join(profileDir, name);
    return `${name}:\n${existsSync(file) ? readFileSync(file, "utf8").split("\n").slice(-60).join("\n") : "isn't there"}`;
  });
  const table = execFileSync("ps", ["-A", "-ww", "-o", "pid=,ppid=,stat=,etime=,time=,args="], { encoding: "utf8" });
  const own = table.split("\n").filter((row) => /electron|claude|sleep|Xvfb/i.test(row));
  return [...files, `processes:\n${own.map((row) => row.slice(0, 200)).join("\n")}`].join("\n\n");
}

/** The processes of the session hosts of the MoonVane with process `pid`. */
export function sessionHosts(pid: number | undefined): number[] {
  const table = execFileSync("ps", ["-A", "-ww", "-o", "pid=,ppid=,args="], { encoding: "utf8" });
  return table.split("\n").flatMap((row) => {
    const [own, parent, ...args] = row.trim().split(/\s+/);
    return Number(parent) === pid && args.some((arg) => arg.startsWith("--session-host=")) ? [Number(own)] : [];
  });
}

/**
 * The memory that process `pid` alone holds. On Linux that leaves out the pages of Electron's program file and the
 * system's libraries, over 100 MB that all of the app's processes share. macOS's `ps` can't tell those apart.
 */
export function ownBytes(pid: number): number {
  const lines = isMac
    ? [execFileSync("ps", ["-o", "rss=", "-p", String(pid)], { encoding: "utf8" })]
    : readFileSync(`/proc/${pid}/status`, "utf8").match(/^Rss(Anon|Shmem):.*$/gm);
  return (lines ?? []).reduce((sum, line) => sum + Number(/\d+/.exec(line)?.[0]) * 1024, 0);
}

type SurfaceOpener = (id: string, body: string, data?: Record<string, unknown>) => Promise<FrameLocator>;

/** Reloads the page and keeps its session's port, so a test can say what the session would when Claude opens a surface. */
export async function surfaceOpener(page: Page): Promise<SurfaceOpener> {
  // String scripts: tests typecheck without the DOM lib.
  await page.addInitScript(`addEventListener("message", (e) => {
    if (e.data?.type === "moonvane:session-port" && e.data.port) window.smokePort = e.data.port;
  })`);
  await page.reload();
  await expect.poll(() => page.evaluate("!!window.smokePort"), { timeout: 15_000 }).toBe(true);
  /** Opens a surface on the stage, and answers with the first drawing with code in it. */
  return async (id, body, data = {}) => {
    const dsl = `surface "${id}" title="Code" slot=stage wait=false {\n${body}\n}`;
    const { surface, summary, diagnostics } = parseAndValidateSurface(dsl);
    expect(diagnostics).toEqual([]);
    const value = { id, rev: 1, surface, summary, data, asker: { kind: "main" }, openedAt: Date.now() };
    const chunk = { type: "CUSTOM", name: "moonvane.surface.open", value, timestamp: value.openedAt };
    const sent = JSON.stringify(JSON.stringify({ type: "chunk", chunk }));
    await page.evaluate(`smokePort.dispatchEvent(new MessageEvent("message", { data: ${sent} }))`);
    return page.frameLocator(".kd-stage-held:not([hidden]) iframe").first();
  };
}
