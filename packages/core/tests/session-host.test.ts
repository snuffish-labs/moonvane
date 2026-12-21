import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { trustFingerprint } from "../src/folder-settings.js";
import type { HostPort } from "../src/pool.js";
import { runSession } from "../src/session/session-host.js";
import { SURFACE_SERVER_NAME } from "../src/surfaces/feature.js";

const dirs: string[] = [];
const claudeBefore = process.env.MOONVANE_CLAUDE;

afterEach(() => {
  if (claudeBefore === undefined) delete process.env.MOONVANE_CLAUDE;
  else process.env.MOONVANE_CLAUDE = claudeBefore;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("a folder's surface kit", () => {
  /** Claude Code asking MoonVane's own MCP server to open a surface that uses the kit's macro. */
  const OPEN_WITH_MACRO = {
    type: "control_request",
    request_id: "open-1",
    request: {
      subtype: "mcp_message",
      server_name: SURFACE_SERVER_NAME,
      message: {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "surface_open", arguments: { dsl: 'surface "m" wait=false { stat value=1 }' } },
      },
    },
  };

  /** Runs a session in a folder with a kit; `heard` is what Claude Code was sent at its start. */
  function sessionWithKit(trusted: boolean) {
    const dir = mkdtempSync(join(tmpdir(), "kladler-host-"));
    dirs.push(dir);
    const project = join(dir, "project");
    mkdirSync(join(project, ".moonvane/surfaces"), { recursive: true });
    writeFileSync(join(project, ".moonvane/surfaces/gate.kdl"), 'surface "gate" title="Release gate" { text "Hi" }');
    writeFileSync(
      join(project, ".moonvane/surfaces/macros.kdl"),
      'define "stat" params=["value"] { text $param.value }',
    );
    writeFileSync(join(project, ".moonvane/surfaces/broken.kdl"), "nonsense");
    const cli = join(dir, "listening-claude.mjs");
    writeFileSync(
      cli,
      `import { appendFileSync } from "node:fs";
appendFileSync("heard", process.argv.join(" "));
process.stdin.on("data", (d) => appendFileSync("heard", d));
process.stdin.once("data", () => console.log(${JSON.stringify(JSON.stringify(OPEN_WITH_MACRO))}));\n`,
    );
    process.env.MOONVANE_CLAUDE = cli;
    const posted: unknown[] = [];
    const stopped = new AbortController();
    const done = runSession({
      argv: [],
      cwd: project,
      pageOrigin: "app://kladler",
      liveKey: "",
      token: "test-token",
      host: { postMessage: (msg) => posted.push(msg), on: () => undefined },
      ...(trusted ? { trustedEnv: JSON.stringify({ [project]: trustFingerprint(project) }) } : {}),
      stdout: () => undefined,
      stderr: () => undefined,
      installProcessHandlers: false,
      signal: stopped.signal,
      onExit: () => undefined,
    });
    const heard = () => (existsSync(join(project, "heard")) ? readFileSync(join(project, "heard"), "utf8") : "");
    const stop = async () => {
      stopped.abort();
      await done;
    };
    return { posted, heard, stop };
  }

  it("goes into the prompt of a session in a folder the user trusts", async () => {
    const { heard, stop } = sessionWithKit(true);
    await vi.waitFor(() => expect(heard()).toContain("surfaces/gate.kdl"), { timeout: 10_000 });
    expect(heard()).not.toContain("surfaces/broken.kdl");
    await vi.waitFor(() => expect(heard()).toContain('Surface \\"m\\" opened'), { timeout: 10_000 });
    await stop();
  }, 20_000);

  it("asks for trust first in a folder that has nothing else to trust", async () => {
    const { posted, heard, stop } = sessionWithKit(false);
    await vi.waitFor(() => expect(JSON.stringify(posted)).toContain('"files":[".moonvane/surfaces"]'));
    expect(heard()).toBe("");
    await stop();
  }, 20_000);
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
