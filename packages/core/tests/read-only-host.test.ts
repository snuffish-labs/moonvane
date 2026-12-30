import { type ChildProcess, fork } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SignIn } from "../src/protocol.js";
import { STOP, STOP_GRACE_MS } from "../src/read-only/host-ask.js";
import type { ReadOnlyRequest } from "../src/read-only/read-only.js";

const homes: string[] = [];
afterEach(() => {
  for (const dir of homes.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const runs = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

/** The host in a process of its own, with a Claude Code that never answers and doesn't mind losing its input. */
function start({
  signIn = { token: "tok" },
  claude: script = "setInterval(() => {}, 1000);",
}: {
  signIn?: SignIn;
  claude?: string;
} = {}) {
  const home = mkdtempSync(join(tmpdir(), "read-only-host-"));
  homes.push(home);
  const bin = join(home, ".local", "bin");
  mkdirSync(bin, { recursive: true });
  const pidFile = join(home, "pid");
  writeFileSync(
    join(bin, "claude"),
    `#!${process.execPath}\nrequire("node:fs").writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));\n${script}\n`,
    { mode: 0o755 },
  );
  const host = fork(join(import.meta.dirname, "..", "src", "read-only-host.ts"), [], {
    execArgv: [
      "--experimental-strip-types",
      "--no-warnings",
      "--conditions=@moonvane/source",
      "--import",
      join(import.meta.dirname, "fixtures", "utility-process.mjs"),
    ],
    env: { ...process.env, HOME: home },
    stdio: ["ignore", "inherit", "inherit", "ipc"],
  });
  const request: ReadOnlyRequest = {
    kind: "first-read",
    cwd: home,
    prompt: "Read",
    timeoutMs: 60_000,
    what: "A read",
    signIn,
  };
  const ended = new Promise((resolve) => host.once("exit", resolve));
  const claude = async () => {
    await vi.waitFor(() => expect(readFileSync(pidFile, "utf8")).toMatch(/^\d+$/), 20_000);
    return Number(readFileSync(pidFile, "utf8"));
  };
  return { host, request, ended, claude, pidFile };
}

// Windows runs no script as `claude`.
describe.skipIf(process.platform === "win32")("the read-only host", () => {
  it.each([
    ["main's stop", (host: ChildProcess) => void host.send(STOP)],
    ["SIGTERM", (host: ChildProcess) => void host.kill()],
  ])("ends on %s and takes Claude Code with it", { timeout: 30_000 }, async (_what, stop) => {
    const { host, request, ended, claude } = start();
    host.send(request);
    const pid = await claude();
    try {
      expect(runs(pid)).toBe(true);
      const at = Date.now();
      stop(host);
      expect(await ended).toBe(0);
      // By itself, before main would kill it.
      expect(Date.now() - at).toBeLessThan(STOP_GRACE_MS);
      await vi.waitFor(() => expect(runs(pid)).toBe(false), 5_000);
    } finally {
      if (runs(pid)) process.kill(pid, "SIGKILL");
    }
  });

  it.each([
    ["says what an ask cost, also one that failed", undefined, 0.25, 700],
    ["leaves out what the session it goes on from had cost", "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b", 0.05, 100],
  ])("%s", { timeout: 30_000 }, async (_what, resume, usd, cacheRead) => {
    const outOfTurns = `
      const say = (msg) => console.log(JSON.stringify(msg));
      require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
        const { type, request_id } = JSON.parse(line);
        if (type === "control_request")
          return say({ type: "control_response", response: { subtype: "success", request_id, response: {} } });
        if (type !== "user") return;
        say({ type: "system", subtype: "init", apiKeySource: "none", session_id: "s" });
        const modelUsage = { opus: { inputTokens: 3, outputTokens: 5, cacheReadInputTokens: 700, cacheCreationInputTokens: 90 } };
        say({ type: "result", subtype: "error_max_turns", session_id: "s", total_cost_usd: 0.25, usage: {}, modelUsage });
      });`;
    const { host, request, ended } = start({ claude: outOfTurns });
    const project = join(request.cwd, ".claude", "projects", "p");
    mkdirSync(project, { recursive: true });
    const modelUsage = { opus: { cacheReadInputTokens: 600 } };
    const costState = JSON.stringify({ type: "cost-state", totalCostUSD: 0.2, modelUsage });
    if (resume) writeFileSync(join(project, `${resume}.jsonl`), `${costState}\n`);
    const replied = new Promise((resolve) => host.once("message", resolve));
    host.send({ ...request, resume });
    expect(await replied).toEqual({
      type: "failed",
      error: "A read stopped: error_max_turns",
      spent: { usd: expect.closeTo(usd), tokens: { input: 3, output: 5, cacheRead, cacheWrite: 90 } },
    });
    await ended;
  });

  it("asks nothing of Claude on its own login when that is signed out", { timeout: 30_000 }, async () => {
    // Answers what the SDK asks at the start as a signed-out Claude Code does, and notes what else comes in.
    const signedOut = `
      const { appendFileSync } = require("node:fs");
      require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
        const { type, request_id } = JSON.parse(line);
        if (type !== "control_request") return appendFileSync("asked", line);
        const account = { tokenSource: "none", apiProvider: "firstParty" };
        const response = { subtype: "success", request_id, response: { commands: [], models: [], account } };
        console.log(JSON.stringify({ type: "control_response", response }));
      });`;
    const { host, request, ended } = start({ signIn: { noProfiles: join(tmpdir(), "none") }, claude: signedOut });
    const replied = new Promise((resolve) => host.once("message", resolve));
    host.send(request);
    expect(await replied).toMatchObject({ type: "failed", error: expect.stringMatching(/claude auth login/) });
    await ended;
    expect(existsSync(join(request.cwd, "asked"))).toBe(false);
  });

  it.each([
    ["right after it was asked", true],
    ["before it was asked anything", false],
  ])("ends without a Claude Code left running when main stops it %s", { timeout: 30_000 }, async (_when, ask) => {
    const { host, request, ended, pidFile } = start();
    if (ask) host.send(request);
    host.send(STOP);
    if (!ask) host.send(request);
    expect(await ended).toBe(0);
    const pid = existsSync(pidFile) ? Number(readFileSync(pidFile, "utf8")) : null;
    if (pid !== null) await vi.waitFor(() => expect(runs(pid)).toBe(false), 5_000);
  });
});
