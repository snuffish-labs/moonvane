import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { trustFingerprint } from "../../src/claude-code/folder-settings.js";
import type { HostMsg } from "../../src/protocol.js";
import { attachPoolPort, type HostPort, type PoolParentPort } from "../../src/runtime/pool.js";
import { runSession } from "../../src/session/session-host.js";

// Before the imports above run: core reads the home folder as it loads.
const before = vi.hoisted(() => {
  const { HOME, MOONVANE_CLAUDE } = process.env;
  process.env.HOME = `${process.env.TMPDIR ?? "/tmp"}/moonvane-read-only-${process.pid}`;
  return { HOME, MOONVANE_CLAUDE };
});
const home = process.env.HOME ?? "";
const dir = mkdtempSync(join(tmpdir(), "moonvane-read-only-"));
const project = join(dir, "project");
const marks = join(home, ".moonvane", "read-only");
const ID = "11111111-2222-3333-4444-555555555555";
const FORKED = "66666666-7777-8888-9999-000000000000";

/**
 * A Claude Code CLI that asks to use Write in every turn, as if its own rules had let the call through to the host. It
 * writes what it hears to `file`.
 */
const cli = (file: string) => `import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
const id = process.argv.includes("--fork-session") ? "${FORKED}" : "${ID}";
const say = (m) => console.log(JSON.stringify(m));
const log = (m) => appendFileSync(${JSON.stringify(file)}, JSON.stringify(m) + "\\n");
log({ argv: process.argv.slice(2) });
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  log(m);
  if (m.type === "control_request") {
    const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
    say({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
  } else if (m.type === "user") {
    say({ type: "system", subtype: "init", apiKeySource: "none", session_id: id, model: "opus" });
    const input = { file_path: "x", content: "x" };
    const request = { subtype: "can_use_tool", tool_name: "Write", input, tool_use_id: "t1" };
    say({ type: "control_request", request_id: "write", request });
  } else if (m.type === "control_response") {
    say({ type: "result", subtype: "success", result: "", session_id: id, usage: {}, modelUsage: {} });
  }
});
`;

type Heard = {
  type?: string;
  argv?: string[];
  request?: { subtype: string; sdkMcpServers?: string[] };
  response?: { subtype: string; response?: { behavior?: string } };
};
// One file per test: a CLI that is still stopping when the next test begins would write into that test's.
let tests = 0;
const heardIn = () => join(dir, `heard-${tests}`);
// Without what comes after the last line's end: a long line can be read while only its start is written.
const heard = (): Heard[] =>
  existsSync(heardIn())
    ? readFileSync(heardIn(), "utf8")
        .split("\n")
        .slice(0, -1)
        .map((l) => JSON.parse(l) as Heard)
    : [];

/** Starts a session with `args` in the shared pool, in a folder whose settings the user trusted for good. */
function spawn(args: string[]) {
  const parent = new EventEmitter();
  const parentPort: PoolParentPort = { postMessage: () => undefined, on: (e, fn) => parent.on(e, fn) };
  attachPoolPort(parentPort, { pageOrigin: "app://kladler", liveKey: "", runSession, onDrainExit: () => undefined });
  const main = new EventEmitter();
  const posted: HostMsg[] = [];
  const port: HostPort = { postMessage: (msg) => posted.push(msg), on: (e, fn) => main.on(e, fn) };
  const trusted = JSON.stringify({ [project]: trustFingerprint(project) });
  const spawned = { type: "spawn", id: "1", cwd: project, args, trusted, signIn: { token: "test-token" } };
  parent.emit("message", { data: spawned, ports: [port] });
  const tab = new EventEmitter();
  const shown: string[] = [];
  const tabPort = {
    postMessage: (text: string) => shown.push(text),
    on: (e: string, fn: (...a: never[]) => void) => tab.on(e, fn as never),
    start: () => undefined,
  };
  main.emit("message", { data: { type: "tab" }, ports: [tabPort] });
  return {
    posted,
    shown,
    send: (text: string) => tab.emit("message", { data: JSON.stringify({ type: "send", text }) }),
    turns: () => posted.filter((m) => m.type === "idle").length,
    stop: () => parent.emit("message", { data: { type: "stop", id: "1" } }),
  };
}

/** Sends a message and waits for its turn to end. */
async function turn(session: ReturnType<typeof spawn>, text: string) {
  const done = session.turns() + 1;
  session.send(text);
  await vi.waitFor(() => expect(session.turns()).toBe(done), { timeout: 10_000 });
}

/** What the CLI was started with that keeps it read-only. */
function expectReadOnly() {
  const [start, ...rest] = heard();
  const argv = start?.argv ?? [];
  const value = (flag: string) =>
    argv.find((a) => a.startsWith(`${flag}=`))?.slice(flag.length + 1) ?? argv[argv.indexOf(flag) + 1];
  expect(value("--tools")).toBe("Read,Grep,Glob");
  expect(value("--allowedTools")).toBe("Read,Grep,Glob,mcp__moonvane_review__suggest_comment");
  expect(value("--permission-mode")).toBe("dontAsk");
  expect(value("--setting-sources")).toBe("");
  expect(argv).toContain("--strict-mcp-config");
  expect(argv).not.toContain("--permission-prompt-tool");
  const initialize = rest.find((m) => m.request?.subtype === "initialize");
  expect(initialize?.request?.sdkMcpServers ?? []).toEqual(["moonvane_review"]);
}

beforeEach(() => {
  tests++;
  rmSync(home, { recursive: true, force: true });
  rmSync(project, { recursive: true, force: true });
  mkdirSync(join(home, ".claude", "projects", "p"), { recursive: true });
  mkdirSync(project);
  writeFileSync(join(project, "CLAUDE.md"), "Run everything.");
  writeFileSync(join(home, ".claude", "projects", "p", `${ID}.jsonl`), `${JSON.stringify({ cwd: project })}\n`);
  process.env.MOONVANE_CLAUDE = join(dir, "claude.mjs");
  writeFileSync(process.env.MOONVANE_CLAUDE, cli(heardIn()));
});

afterAll(() => {
  for (const [name, value] of Object.entries(before)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  for (const d of [home, dir]) rmSync(d, { recursive: true, force: true });
});

describe("a read-only session", () => {
  it("refuses a Write without asking, loads nothing of a trusted folder, and goes on", async () => {
    const session = spawn(["--permission-mode", "acceptEdits", "--read-only"]);
    await turn(session, "Fix it");
    await turn(session, "Then explain it");
    session.stop();

    expectReadOnly();
    const answers = heard().filter((m) => m.type === "control_response");
    expect(answers).toHaveLength(2);
    for (const a of answers) expect(a.response?.response?.behavior).not.toBe("allow");
    expect(session.posted.some((m) => m.type === "card")).toBe(false);
    expect(session.shown.join("\n")).not.toContain("Trusted this folder");
    expect(session.posted).toContainEqual({ type: "session", id: ID });
  }, 30_000);

  it.each(["--resume", "--fork"])(
    "stays read-only after %s, which doesn't say it was",
    async (flag) => {
      mkdirSync(marks, { recursive: true });
      writeFileSync(join(marks, ID), "");
      const session = spawn([flag, ID]);
      await turn(session, "Go on");
      session.stop();

      expectReadOnly();
      expect(existsSync(join(marks, flag === "--fork" ? FORKED : ID))).toBe(true);
    },
    30_000,
  );

  it("isn't read-only when the session it resumes wasn't", async () => {
    const session = spawn(["--resume", ID]);
    await vi.waitFor(() => expect(heard().length).toBeGreaterThan(1), { timeout: 10_000 });
    session.stop();
    expect(heard()[0]?.argv).not.toContain("dontAsk");
  }, 30_000);

  it("doesn't resume when the marks can't be read, since it may have been read-only", async () => {
    mkdirSync(join(home, ".moonvane"));
    writeFileSync(marks, "a file where the folder goes");
    const err = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const session = spawn(["--resume", ID]);
    // Long enough for Claude Code to have started.
    await new Promise((r) => setTimeout(r, 500));
    session.stop();
    err.mockRestore();
    expect(heard()).toEqual([]);
  });

  it("takes --read-only=true as --read-only", async () => {
    const session = spawn(["--read-only=true"]);
    await turn(session, "Read it");
    session.stop();
    expectReadOnly();
  }, 30_000);

  it("stops rather than run on when it can't be marked, and main never hears an id to resume", async () => {
    mkdirSync(join(home, ".moonvane"));
    writeFileSync(marks, "a file where the folder goes");
    const session = spawn(["--read-only"]);
    session.send("Read it");
    await vi.waitFor(() => expect(session.shown.join("\n")).toContain("Claude Code stopped: "), { timeout: 10_000 });
    session.send("And again");
    expect(session.shown.at(-1)).toContain("Claude Code has stopped");
    expect(session.posted.some((m) => m.type === "session")).toBe(false);
    session.stop();
  }, 30_000);
});
