import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { HostPort } from "../src/pool.js";
import { runSession } from "../src/session/session-host.js";

const dirs: string[] = [];
const claudeBefore = process.env.MOONVANE_CLAUDE;

afterEach(() => {
  if (claudeBefore === undefined) delete process.env.MOONVANE_CLAUDE;
  else process.env.MOONVANE_CLAUDE = claudeBefore;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("a session host's stop", () => {
  it("ends at once while Claude Code is still starting, without waiting on an interrupt it never answers", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kladler-host-"));
    dirs.push(dir);
    const project = join(dir, "project");
    mkdirSync(project);
    // A Claude Code CLI that starts, as one with no network does, and never answers: no account, no interrupt.
    const cli = join(dir, "silent-claude.mjs");
    writeFileSync(
      cli,
      `import { writeFileSync } from "node:fs";\nwriteFileSync("started", "");\nprocess.stdin.resume();\n`,
    );
    process.env.MOONVANE_CLAUDE = cli;
    const host: HostPort = { postMessage: () => undefined, on: () => undefined };
    let stop = (_reason: string): void => {
      throw new Error("The session never offered its stop");
    };
    const exited: number[] = [];
    const done = runSession({
      argv: [],
      cwd: project,
      pageOrigin: "app://kladler",
      liveKey: "",
      token: "test-token",
      host,
      stdout: () => undefined,
      stderr: () => undefined,
      installProcessHandlers: false,
      onStopReady: (fn) => {
        stop = fn;
      },
      onExit: (code) => exited.push(code),
    });
    await vi.waitFor(() => expect(existsSync(join(project, "started"))).toBe(true), { timeout: 10_000 });

    stop("stopped");
    await vi.waitFor(() => expect(exited).toEqual([0]), { timeout: 1_000 });
    await done;
  }, 20_000);
});
