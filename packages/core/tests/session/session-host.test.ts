import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { otherAppKind } from "../../src/cards/other-app.js";
import { trustFingerprint } from "../../src/claude-code/folder-settings.js";
import { type ApprovalCard, type HostMsg, OPEN_OTHER_APP_TOOL } from "../../src/protocol.js";
import type { Clock } from "../../src/runtime/lifecycle.js";
import type { HostPort } from "../../src/runtime/pool.js";
import { SESSION_CAPS } from "../../src/session/caps.js";
import { MOONVANE_AUTO_ALLOWED_TOOLS } from "../../src/session/hub.js";
import { runSession } from "../../src/session/session-host.js";
import { SURFACE_SERVER_NAME } from "../../src/surfaces/feature.js";

const dirs: string[] = [];
const claudeBefore = process.env.MOONVANE_CLAUDE;

afterEach(() => {
  if (claudeBefore === undefined) delete process.env.MOONVANE_CLAUDE;
  else process.env.MOONVANE_CLAUDE = claudeBefore;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("a folder's surface kit", () => {
  const WITH_MACRO = 'surface "m" wait=false { stat value=1 }';
  /** Claude Code calling a tool of MoonVane's own MCP server for surfaces. */
  const calls = (name: string, args: Record<string, string>) => ({
    type: "control_request",
    request_id: "open-1",
    request: {
      subtype: "mcp_message",
      server_name: SURFACE_SERVER_NAME,
      message: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } },
    },
  });
  const opens = (dsl: string) => calls("surface_open", { dsl });

  /** Runs a session in a folder with a kit; `heard` is what Claude Code was sent at its start. */
  function sessionWithKit(trusted: boolean, dsl = WITH_MACRO, argv: string[] = []) {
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
    return sessionIn(dir, trusted, opens(dsl), argv);
  }

  /** Runs a session in `dir`'s `project`, whose Claude Code asks `first` of MoonVane once it has started. */
  function sessionIn(dir: string, trusted: boolean, first: object, argv: string[]) {
    const project = join(dir, "project");
    const cli = join(dir, "listening-claude.mjs");
    writeFileSync(
      cli,
      `import { appendFileSync } from "node:fs";
appendFileSync("heard", process.argv.join(" "));
process.stdin.on("data", (d) => appendFileSync("heard", d));
process.stdin.once("data", () => console.log(${JSON.stringify(JSON.stringify(first))}));\n`,
    );
    process.env.MOONVANE_CLAUDE = cli;
    const posted: unknown[] = [];
    let toHost: (data: unknown) => void = () => undefined;
    const stopped = new AbortController();
    const done = runSession({
      argv,
      cwd: project,
      pageOrigin: "app://kladler",
      liveKey: "",
      signIn: { token: "test-token" },
      host: { postMessage: (msg) => posted.push(msg), on: (_event, fn) => void (toHost = (data) => fn({ data })) },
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
    return { posted, heard, stop, toHost: (data: unknown) => toHost(data) };
  }

  it("goes into the prompt of a session in a folder the user trusts", async () => {
    const { heard, stop } = sessionWithKit(true);
    await vi.waitFor(() => expect(heard()).toContain("surfaces/gate.kdl"), { timeout: 10_000 });
    expect(heard()).not.toContain("surfaces/broken.kdl");
    await vi.waitFor(() => expect(heard()).toContain('Surface \\"m\\" opened'), { timeout: 10_000 });
    await stop();
  }, 20_000);

  it("opens a drawing with code only in a session started with them on", async () => {
    const dsl = 'surface "m" wait=false { sandbox "<p>Hi</p>" label="Hi" }';
    const off = sessionWithKit(true, dsl);
    await vi.waitFor(() => expect(off.heard()).toContain("[sandbox-off]"), { timeout: 10_000 });
    await off.stop();
    const on = sessionWithKit(true, dsl, ["--code-drawings"]);
    await vi.waitFor(() => expect(on.heard()).toContain('Surface \\"m\\" opened'), { timeout: 10_000 });
    await on.stop();
  }, 20_000);

  it("opens a drawing with code, or refuses it, as the user has them now, also while it starts", async () => {
    const dsl = 'surface "m" wait=false { sandbox "<p>Hi</p>" label="Hi" }';
    for (const [argv, on, answer] of [
      [["--code-drawings"], false, "[sandbox-off]"],
      [[], true, 'Surface \\"m\\" opened'],
    ] as const) {
      const { heard, stop, toHost } = sessionWithKit(true, dsl, [...argv]);
      toHost({ type: "code-drawings", on });
      await vi.waitFor(() => expect(heard()).toContain(answer), { timeout: 10_000 });
      await stop();
    }
  }, 20_000);

  it("tells a session in a folder without a kit of the user's own templates, and hands it one's source", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kladler-host-"));
    dirs.push(dir);
    mkdirSync(join(dir, "project"));
    const own = join(dir, "library");
    mkdirSync(own);
    writeFileSync(
      join(own, "ships.kdl"),
      '# when: To explain shipping.\nsurface "ships" title="How an order ships" { text "Packed" }',
    );
    writeFileSync(join(own, "untold.kdl"), 'surface "u" title="Kept from Claude" { text "Hi" }');
    writeFileSync(join(own, "broken.kdl"), "nonsense");
    const argv = ["--own-templates", own, "--untold-template", join(own, "untold.kdl")];
    const { heard, stop } = sessionIn(dir, false, calls("surface_template", { file: "ships.kdl" }), argv);
    await vi.waitFor(() => expect(heard()).toContain('`ships.kdl`: \\"How an order ships\\", for'), {
      timeout: 10_000,
    });
    expect(heard()).not.toContain("Kept from Claude");
    expect(heard()).not.toContain("broken.kdl");
    expect(heard()).not.toContain("Save as template");
    await vi.waitFor(() => expect(heard()).toContain('text \\"Packed\\"'), { timeout: 10_000 });
    await stop();
  }, 20_000);

  it("lists as many templates as main says, the ones used last first, and offers to save one when main says so", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kladler-host-"));
    dirs.push(dir);
    mkdirSync(join(dir, "project"));
    const own = join(dir, "library");
    mkdirSync(own);
    writeFileSync(join(own, "late.kdl"), 'surface "late" title="Late orders by week" { text "Hi" }');
    writeFileSync(join(own, "ships.kdl"), 'surface "ships" title="How an order ships" { text "Packed" }');
    const flags = ["--own-templates", own, "--offer-save-template", "--used-template", join(own, "ships.kdl")];
    const one = sessionIn(dir, false, {}, [...flags, "--templates-most", "1"]);
    await vi.waitFor(() => expect(one.heard()).toContain("- and 1 more, which this list has no room for"), {
      timeout: 10_000,
    });
    expect(one.heard()).toContain('`ships.kdl`: \\"How an order ships\\"');
    expect(one.heard()).not.toContain("Late orders by week");
    expect(one.heard()).toContain("you may say once that the user can keep it with Save as template.");
    await one.stop();

    rmSync(join(dir, "project", "heard"));
    const none = sessionIn(dir, false, {}, [...flags, "--templates-most", "0"]);
    await vi.waitFor(() => expect(none.heard()).toContain("Save as template."), { timeout: 10_000 });
    expect(none.heard()).not.toContain("ships.kdl");
    expect(none.heard()).not.toContain("surface_template");
    await none.stop();
  }, 30_000);

  it("has a session that makes a template told so, and hands main each draft it draws", async () => {
    const dsl = 'surface "late" title="Late orders by week" wait=false { text "Five were late" }';
    const dir = mkdtempSync(join(tmpdir(), "kladler-host-"));
    dirs.push(dir);
    mkdirSync(join(dir, "project"));
    const makes = sessionIn(dir, false, opens(dsl), ["--makes-template"]);
    const draft = {
      type: "template-draft",
      surface: "late",
      dsl: expect.stringContaining('title="Late orders by week"'),
    };
    await vi.waitFor(() => expect(makes.posted).toContainEqual(draft), { timeout: 10_000 });
    expect(makes.heard()).toContain("This session makes a template");
    await makes.stop();

    // The draft is gone, as main says later; or the session makes none.
    for (const [argv, gone, answer] of [
      [["--makes-template"], true, "The template's draft was saved or deleted"],
      [[], false, 'Surface \\"late\\" opened'],
    ] as const) {
      rmSync(join(dir, "project", "heard"));
      const other = sessionIn(dir, false, opens(dsl), [...argv]);
      if (gone) other.toHost({ type: "template-draft-gone" });
      await vi.waitFor(() => expect(other.heard()).toContain(answer), { timeout: 10_000 });
      expect(other.heard().includes("This session makes a template")).toBe(argv.length > 0);
      expect(JSON.stringify(other.posted)).not.toContain("template-draft");
      await other.stop();
    }
  }, 60_000);

  it("begins a template's session on the source the user left in its draft, which Claude draws nothing over", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kladler-host-"));
    dirs.push(dir);
    mkdirSync(join(dir, "project"));
    const dsl = 'surface "late" title="Late orders by week" wait=false { text "From Claude" }';
    const makes = sessionIn(dir, false, opens(dsl), ["--makes-template", "--draft-surface=late"]);
    const mine = dsl.replace("From Claude", "My own");
    makes.toHost({ type: "template-draft-edited", dsl: mine, edit: "e1" });
    await vi.waitFor(() => expect(makes.heard()).toContain("Nothing was drawn."), { timeout: 10_000 });
    expect(makes.heard()).toContain("My own");
    expect(makes.posted.filter((m) => JSON.stringify(m).includes("template-draft"))).toEqual([
      { type: "template-draft", surface: "late", dsl: mine, edit: "e1" },
    ]);
    await makes.stop();
  }, 30_000);

  it("asks for trust first in a folder that has nothing else to trust", async () => {
    const { posted, heard, stop } = sessionWithKit(false);
    await vi.waitFor(() => expect(JSON.stringify(posted)).toContain('"files":[".moonvane/surfaces"]'));
    expect(heard()).toBe("");
    await stop();
  }, 20_000);
});

describe("a session's other folders", () => {
  it("reach Claude Code as it starts and as they change, for their files alone", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kladler-host-"));
    dirs.push(dir);
    const cli = join(dir, "listening-claude.mjs");
    writeFileSync(
      cli,
      `import { appendFileSync } from "node:fs";
appendFileSync("heard", process.argv.join(" ") + "\\n");
process.stdin.on("data", (d) => appendFileSync("heard", d));\n`,
    );
    process.env.MOONVANE_CLAUDE = cli;
    let toHost: (data: unknown) => void = () => undefined;
    const stopped = new AbortController();
    const done = runSession({
      argv: [],
      cwd: dir,
      pageOrigin: "app://kladler",
      liveKey: "",
      signIn: { token: "test-token" },
      host: { postMessage: () => undefined, on: (_event, fn) => void (toHost = (data) => fn({ data })) },
      stdout: () => undefined,
      stderr: () => undefined,
      installProcessHandlers: false,
      signal: stopped.signal,
      onExit: () => undefined,
    });
    toHost({ type: "folders", folders: ["/work/checkout-api", "/work/docs"] });
    const heard = () => (existsSync(join(dir, "heard")) ? readFileSync(join(dir, "heard"), "utf8") : "");
    const given = () =>
      [...heard().matchAll(/"additionalDirectories":(\[[^\]]*\])/g)].map(([, folders]) => JSON.parse(folders ?? ""));
    await vi.waitFor(() => expect(given()).toEqual([["/work/checkout-api", "/work/docs"]]), { timeout: 10_000 });
    toHost({ type: "folders", folders: ["/work/docs"] });
    toHost({ type: "folders", folders: [] });
    await vi.waitFor(() => expect(given().slice(1)).toEqual([["/work/docs"], []]), { timeout: 10_000 });
    // As `--add-dir` their skills, agents and plugins would load too.
    expect(heard()).not.toContain("--add-dir");
    stopped.abort();
    await done;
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
      signIn: { token: "test-token" },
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

  it("doesn't hand what waits for the turn's end to the Claude Code it is closing", async () => {
    const dir = mkdtempSync(join(tmpdir(), "kladler-host-"));
    dirs.push(dir);
    const project = join(dir, "project");
    mkdirSync(project);
    // It ends the turn it is told to interrupt, as Claude Code does, before it answers that.
    const cli = join(dir, "working-claude.mjs");
    writeFileSync(
      cli,
      `import { createInterface } from "node:readline";
const say = (m) => console.log(JSON.stringify(m));
const session_id = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b";
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type !== "control_request") return;
  if (m.request.subtype === "interrupt") {
    const spent = { duration_ms: 1, duration_api_ms: 1, num_turns: 1, total_cost_usd: 0, usage: {}, modelUsage: {} };
    say({ type: "result", subtype: "error_during_execution", is_error: true, errors: [], permission_denials: [], uuid: "r", session_id, ...spent });
  }
  const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
  const answer = () => say({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
  setTimeout(answer, m.request.subtype === "interrupt" ? 200 : 0);
});
`,
    );
    process.env.MOONVANE_CLAUDE = cli;
    const posted: HostMsg[] = [];
    let fromMain: (e: { data: unknown }) => void = () => undefined;
    const stopped = new AbortController();
    const done = runSession({
      argv: [],
      cwd: project,
      pageOrigin: "app://kladler",
      liveKey: "",
      signIn: { token: "test-token" },
      host: { postMessage: (msg) => void posted.push(msg), on: (_event, fn) => void (fromMain = fn) },
      stdout: () => undefined,
      stderr: () => undefined,
      installProcessHandlers: false,
      signal: stopped.signal,
      onExit: () => undefined,
    });
    await vi.waitFor(() => expect(posted).toContainEqual({ type: "ready" }), { timeout: 10_000 });
    const by = { who: "moonvane", label: "taken back", takenBack: 1 };
    for (const id of ["a", "b"]) fromMain({ data: { type: "say", text: `Message ${id}`, by, id } });
    await vi.waitFor(() => expect(posted).toContainEqual({ type: "said", id: "a" }), { timeout: 10_000 });
    stopped.abort();
    await done;
    expect(posted.filter((m) => m.type === "idle").length).toBeGreaterThan(0);
    expect(posted.filter((m) => m.type === "said")).toEqual([{ type: "said", id: "a" }]);
  }, 20_000);
});

/**
 * A Claude Code CLI that does what the message says: "auto" or "manual" is a compact of that kind and "compacted" its
 * end, each through the session's hooks, and "phase_done", "work_done", "report {…}" or "read_notes {…}" calls that tool. "run …" is that command, before it runs, "ask …" Claude Code asking about it, "open Calculator" the call for that, and "list" lists the tools of the server that has work_done. What it was told back lands in
 * the file `told`, a line each, and then the turn ends. Each user message lands in the file `got`.
 */
const OBEDIENT_CLI = `import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
const say = (m) => console.log(JSON.stringify(m));
const id = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a21";
let hooks = {};
const done = () => say({ type: "result", subtype: "success", result: "", session_id: id, total_cost_usd: 0, duration_ms: 1, usage: {}, modelUsage: {} });
const ask = (request) => say({ type: "control_request", request_id: "ask", request });
const hook = (name, input, at = 0) =>
  ask({ subtype: "hook_callback", callback_id: hooks[name].at(at).hookCallbackIds[0], input: { hook_event_name: name, session_id: id, transcript_path: "", cwd: "", ...input } });
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  if (m.type === "control_response") {
    appendFileSync("told", JSON.stringify(m.response.response) + "\\n");
    done();
  } else if (m.type === "control_request") {
    if (m.request.subtype === "initialize") hooks = m.request.hooks;
    if (m.request.subtype === "interrupt") appendFileSync("told", '"interrupt"\\n');
    const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
    say({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
  } else if (m.type === "user") {
    say({ type: "system", subtype: "init", apiKeySource: "none", session_id: id, model: "opus" });
    const text = m.message.content;
    appendFileSync("got", JSON.stringify(text) + "\\n");
    if (m.shouldQuery === false) return;
    const [, name, input] = /^(phase_done|work_done|report|read_notes) ?(.*)$/.exec(text) ?? [];
    if (text === "list") ask({ subtype: "mcp_message", server_name: "kladler-phase", message: { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} } });
    else if (text === "find Calculator") ask({ subtype: "mcp_message", server_name: "moonvane-other-apps", message: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "find_other_app", arguments: { what: "Calculator" } } } });
    else if (name) ask({ subtype: "mcp_message", server_name: "kladler-phase", message: { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: JSON.parse(input || "{}") } } });
    else if (text.startsWith("run ")) hook("PreToolUse", { tool_name: "Bash", tool_input: { command: text.slice(4) }, tool_use_id: "t1" });
    else if (text.startsWith("ask ")) ask({ subtype: "can_use_tool", tool_name: "Bash", input: { command: text.slice(4) }, tool_use_id: "t3", permission_suggestions: [] });
    else if (text === "open Calculator") hook("PreToolUse", { tool_name: "mcp__moonvane-other-apps__open_other_app", tool_input: { id: "com.apple.calculator", name: "Calculator" }, tool_use_id: "t2" }, -1);
    else if (text === "compacted" || text === "compacted-manual") hook("PostCompact", { trigger: text === "compacted" ? "auto" : "manual", compact_summary: "" });
    else hook("PreCompact", { trigger: text, custom_instructions: null });
  }
});
`;

/** A session on `cli` (null: there is no such program), with main's end of its port and one tab. */
function sessionOn(
  cli: string | null,
  files: Record<string, string> = {},
  argv: string[] = [],
  onPost?: (msg: HostMsg, reply: (data: object) => void) => void,
  mainClock?: Clock,
) {
  const dir = mkdtempSync(join(tmpdir(), "kladler-host-"));
  dirs.push(dir);
  const project = join(dir, "project");
  mkdirSync(join(project, ".claude"), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(project, name), text);
  process.env.MOONVANE_CLAUDE = join(dir, "claude.mjs");
  // It says which process it is, so that `stop` can wait for its end.
  const pidFile = join(dir, "pid");
  const saysPid = `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(pidFile)}, String(process.pid));\n`;
  if (cli !== null) writeFileSync(process.env.MOONVANE_CLAUDE, saysPid + cli);
  const main = new EventEmitter();
  const tab = new EventEmitter();
  const posted: HostMsg[] = [];
  const shown: string[] = [];
  const stopped = new AbortController();
  const fromMain = (data: object) => main.emit("message", { data });
  const done = runSession({
    argv,
    cwd: project,
    pageOrigin: "app://kladler",
    liveKey: "",
    signIn: { token: "test-token" },
    host: {
      postMessage: (msg) => {
        posted.push(msg);
        onPost?.(msg, fromMain);
      },
      on: (e, fn) => main.on(e, fn),
    },
    stdout: () => undefined,
    stderr: () => undefined,
    installProcessHandlers: false,
    mainClock,
    signal: stopped.signal,
    onExit: () => undefined,
  });
  main.emit("message", {
    data: { type: "tab" },
    ports: [
      {
        postMessage: (text: string) => shown.push(text),
        on: (e: string, fn: (...a: never[]) => void) => tab.on(e, fn as never),
        start: () => undefined,
      },
    ],
  });
  const idle = () => posted.filter((m) => m.type === "idle").length;
  const compactCards = () => posted.flatMap((m) => (m.type === "card" && m.card.kind === "compact" ? [m.card.id] : []));
  return {
    project,
    posted,
    shown,
    fromMain,
    fromTab: (text: string) => tab.emit("message", { data: text }),
    /** Has Claude Code do `what`, and gives what it was told back. */
    turn: async (what: string): Promise<unknown> => {
      const next = idle() + 1;
      tab.emit("message", { data: JSON.stringify({ type: "send", text: what }) });
      await vi.waitFor(() => expect(idle()).toBe(next), { timeout: 10_000 });
      return JSON.parse(readFileSync(join(project, "told"), "utf8").trim().split("\n").at(-1) ?? "");
    },
    compactCards,
    /** The "Hand off or compact?" cards still open. */
    openCompactCards: () => compactCards().filter((id) => !posted.some((m) => m.type === "card-closed" && m.id === id)),
    stop: async () => {
      stopped.abort();
      await done;
      // It may still write what it was told last, in the folder that goes after the test.
      if (existsSync(pidFile)) await ended(Number(readFileSync(pidFile, "utf8")));
    },
  };
}

/** Waits until the process `pid` is gone. */
const ended = (pid: number) =>
  vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow("ESRCH"), { timeout: 10_000 });

describe("a plan session's automatic compact", () => {
  it("pauses Claude in PreCompact until the user picks Compact & continue or Write handoff (PL12)", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    s.fromMain({ type: "plan" });
    let settled = false;
    const first = s.turn("auto").then((res) => {
      settled = true;
      return res;
    });
    await vi.waitFor(() => expect(s.openCompactCards()).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 80));
    expect(settled).toBe(false);

    // Compact & continue: lets Claude Code compact right now and continue.
    const firstCard = s.openCompactCards()[0];
    s.fromMain({ type: "answer", id: firstCard, answer: { compact: true } });
    expect(await first).toEqual({});
    expect(s.openCompactCards()).toEqual([]);
    expect(s.posted).toContainEqual({
      type: "card-closed",
      id: firstCard,
      outcome: { answer: { compact: true } },
    });

    // A later automatic compact pauses again; Write handoff blocks the compact and stops the turn cleanly.
    const second = s.turn("auto");
    await vi.waitFor(() => expect(s.openCompactCards()).toHaveLength(1));
    const secondCard = s.openCompactCards()[0];
    s.fromMain({ type: "answer", id: secondCard, answer: { compact: false } });
    expect(await second).toEqual(
      expect.objectContaining({
        decision: "block",
        continue: false,
      }),
    );
    expect(s.posted).toContainEqual({
      type: "card-closed",
      id: secondCard,
      outcome: { answer: { compact: false } },
    });
    // Before the hook's answer, on which Claude Code would work on.
    expect(readFileSync(join(s.project, "told"), "utf8").trim().split("\n").at(-2)).toBe('"interrupt"');
    expect(s.posted.filter((m) => m.type === "interrupted")).toHaveLength(1);
    await s.stop();
  }, 20_000);

  it("closes its card as cancelled when the session stops while paused in PreCompact", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    s.fromMain({ type: "plan" });
    s.fromTab(JSON.stringify({ type: "send", text: "auto" }));
    await vi.waitFor(() => expect(s.openCompactCards()).toHaveLength(1));
    const cardId = s.openCompactCards()[0];
    await s.stop();
    expect(s.openCompactCards()).toEqual([]);
    const closed = s.posted.find((m) => m.type === "card-closed" && m.id === cardId);
    expect(closed).toBeDefined();
    expect(closed?.type === "card-closed" && closed.outcome !== undefined && "cancelled" in closed.outcome).toBe(true);
  }, 20_000);

  it("blocks compacting instead of compacting when the turn is interrupted while paused in PreCompact", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    s.fromMain({ type: "plan" });
    const turn = s.turn("auto");
    await vi.waitFor(() => expect(s.openCompactCards()).toHaveLength(1));
    const cardId = s.openCompactCards()[0];
    s.fromTab(JSON.stringify({ type: "interrupt" }));
    expect(await turn).toEqual(
      expect.objectContaining({
        decision: "block",
        continue: false,
      }),
    );
    const closed = s.posted.find((m) => m.type === "card-closed" && m.id === cardId);
    expect(closed?.type === "card-closed" && closed.outcome !== undefined && "cancelled" in closed.outcome).toBe(true);
    await s.stop();
  }, 20_000);

  it("is never held when the user asked for it, nor in a session that runs no plan", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    expect(await s.turn("auto")).toEqual({});
    s.fromMain({ type: "plan" });
    expect(await s.turn("manual")).toEqual({});
    expect(s.compactCards()).toEqual([]);
    // Manual compact did not disable pausing on a later automatic compact.
    const auto = s.turn("auto");
    await vi.waitFor(() => expect(s.openCompactCards()).toHaveLength(1));
    s.fromMain({ type: "answer", id: s.openCompactCards()[0], answer: { compact: true } });
    expect(await auto).toEqual({});
    await s.stop();
  }, 20_000);
});

describe("Claude's phase_done tool", () => {
  it("tells main the phase is finished", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    expect(JSON.stringify(await s.turn("phase_done"))).toContain("Phase completion noted by MoonVane.");
    expect(s.posted).toContainEqual({ type: "phase-done" });
    await s.stop();
  }, 20_000);

  it("gives main its time to answer by the clock that stands still while no MoonVane is there", async () => {
    const waits: number[] = [];
    const clock: Clock = {
      now: Date.now,
      setTimeout: (_fn, ms) => waits.push(ms),
      clearTimeout: () => undefined,
    };
    const answers = (msg: HostMsg, reply: (data: object) => void) =>
      msg.type === "phase-done" && reply({ type: "phase-done-reply", ask: msg.ask, ok: true });
    const s = sessionOn(OBEDIENT_CLI, {}, [], answers, clock);
    s.fromMain({ type: "plan" });
    await s.turn("phase_done");
    expect(waits).toEqual([15_000]);
    await s.stop();
  }, 20_000);

  it("refuses phase_done in a plan session when main reports open checkboxes, and accepts once ticked", async () => {
    let calls = 0;
    const s = sessionOn(OBEDIENT_CLI, {}, [], (msg, reply) => {
      if (msg.type !== "phase-done" || !("ask" in msg) || typeof msg.ask !== "number") return;
      calls += 1;
      if (calls === 1) {
        reply({
          type: "phase-done-reply",
          ask: msg.ask,
          ok: false,
          phase: 2,
          name: "Checkout screens",
          file: "docs/plan.md",
          open: ["Cart", "Pay"],
        });
      } else {
        reply({ type: "phase-done-reply", ask: msg.ask, ok: true });
      }
    });
    s.fromMain({ type: "plan" });

    const refused = JSON.stringify(await s.turn("phase_done"));
    expect(refused).toContain('"isError":true');
    expect(refused).toContain("Phase 2 (Checkout screens)");
    expect(refused).toContain("- Cart");
    expect(refused).toContain("- Pay");
    expect(refused).toContain("docs/plan.md");

    const accepted = JSON.stringify(await s.turn("phase_done"));
    expect(accepted).not.toContain('"isError":true');
    expect(accepted).toContain("Phase completion noted by MoonVane.");
    await s.stop();
  }, 20_000);
});

describe("Claude's work_done tool", () => {
  it("is in Claude's view from the start, so that calling it takes no search first", async () => {
    const s = sessionOn(OBEDIENT_CLI, {}, ["--started-by-coordinator"]);
    const { mcp_response } = (await s.turn("list")) as {
      mcp_response: { result: { tools: { name: string; _meta?: Record<string, unknown> }[] } };
    };
    const loaded = mcp_response.result.tools.map((t) => [t.name, t._meta?.["anthropic/alwaysLoad"]]);
    expect(loaded).toEqual(["phase_done", "work_done", "report", "read_notes"].map((name) => [name, true]));
    await s.stop();
  }, 20_000);

  it("tells main the session's work is finished, before the turn ends", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    expect(JSON.stringify(await s.turn("work_done"))).toContain("Noted by MoonVane.");
    const told = s.posted.map((m) => m.type);
    expect(told.indexOf("work-done")).toBeGreaterThan(-1);
    expect(told.indexOf("work-done")).toBeLessThan(told.lastIndexOf("idle"));
    await s.stop();
  }, 20_000);
});

describe("Claude's report tool", () => {
  const report = { done: "The export and its tests", left: "Nothing", learned: "The library is pinned" };
  const reports = (s: ReturnType<typeof sessionOn>) => s.posted.filter((m) => m.type === "report");

  it("tells main what a session a coordinator started reports, and refuses one that says nothing was done", async () => {
    const s = sessionOn(OBEDIENT_CLI, {}, ["--started-by-coordinator"]);
    const refused = JSON.stringify(await s.turn(`report ${JSON.stringify({ ...report, done: " " })}`));
    expect(refused).toContain('"isError":true');
    expect(refused).toContain("say in `done` what you did");
    expect(reports(s)).toEqual([]);
    expect(JSON.stringify(await s.turn(`report ${JSON.stringify(report)}`))).not.toContain("isError");
    expect(reports(s)).toEqual([{ type: "report", ...report }]);
    // It marks nothing.
    expect(s.posted).not.toContainEqual({ type: "work-done" });
    await s.stop();
  }, 20_000);

  it("isn't there in any other session", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    expect(JSON.stringify(await s.turn(`report ${JSON.stringify(report)}`))).toContain("report not found");
    expect(reports(s)).toEqual([]);
    await s.stop();
  }, 20_000);
});

describe("Claude's tools for the other apps on the computer", () => {
  it("ask main where there is something that can use them, and aren't there elsewhere", async () => {
    const s = sessionOn(OBEDIENT_CLI, {}, ["--other-apps"], (msg, reply) => {
      if (msg.type === "app") reply({ type: "app-answered", ask: msg.ask, text: `asked ${JSON.stringify(msg.call)}` });
    });
    expect(JSON.stringify(await s.turn("find Calculator"))).toContain("find_other_app");
    await s.stop();
    const without = sessionOn(OBEDIENT_CLI);
    // Claude Code's ask for a server that isn't there has an error and no response, which the fake can't write down.
    await expect(without.turn("find Calculator")).rejects.toThrow("undefined");
    expect(without.posted.filter(({ type }) => type === "app")).toEqual([]);
    await without.stop();
  }, 20_000);

  it("wait for you on a card in a scheduled run, also for an app you always allow", async () => {
    const cards = (s: ReturnType<typeof sessionOn>) => s.posted.flatMap((m) => (m.type === "card" ? [m.card] : []));
    const kind = otherAppKind(OPEN_OTHER_APP_TOOL, { id: "com.apple.calculator", name: "Calculator" });
    const auto = ["--other-apps", "--permission-mode", "auto"];
    const own = sessionOn(OBEDIENT_CLI, {}, auto);
    own.fromMain({ type: "always", kinds: [kind] });
    expect(await own.turn("open Calculator")).toMatchObject({ hookSpecificOutput: { permissionDecision: "ask" } });
    expect(cards(own)).toEqual([]);
    await own.stop();
    const run = sessionOn(OBEDIENT_CLI, {}, [...auto, "--scheduled"]);
    run.fromMain({ type: "always", kinds: [kind] });
    const told = run.turn("open Calculator");
    await vi.waitFor(() => expect(cards(run)).toHaveLength(1), { timeout: 10_000 });
    expect(cards(run)[0]).toMatchObject({ app: { name: "Calculator" }, rule: null });
    run.fromMain({ type: "answer", id: cards(run)[0]?.id, answer: { decision: "deny" } });
    expect(await told).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
    await run.stop();
  }, 20_000);
});

describe("a push", () => {
  const cards = (s: ReturnType<typeof sessionOn>) => s.posted.flatMap((m) => (m.type === "card" ? [m.card] : []));

  it("waits for you on a card in a session a coordinator started, in Auto too, and each time anew until you press Always", async () => {
    const s = sessionOn(OBEDIENT_CLI, {}, ["--started-by-coordinator", "--permission-mode", "auto"]);
    for (const [i, decision] of (["allow", "deny"] as const).entries()) {
      const told = s.turn("run git push");
      await vi.waitFor(() => expect(cards(s)).toHaveLength(i + 1), { timeout: 10_000 });
      expect(cards(s)[i]).toMatchObject({
        kind: "approval",
        tool: "Bash",
        detail: "git push",
        rule: expect.stringMatching(/^git push \(in /),
      });
      s.fromMain({ type: "answer", id: cards(s)[i]?.id, answer: { decision } });
      expect(await told).toMatchObject({ hookSpecificOutput: { permissionDecision: i === 0 ? "ask" : "deny" } });
    }
    expect(await s.turn("run git status")).toEqual({});
    expect(cards(s)).toHaveLength(2);
    const always = s.turn("run git push");
    await vi.waitFor(() => expect(cards(s)).toHaveLength(3), { timeout: 10_000 });
    s.fromMain({ type: "answer", id: cards(s)[2]?.id, answer: { decision: "always" } });
    await always;
    const said = s.posted.filter((m) => m.type === "always");
    expect(said).toEqual([
      { type: "always", kinds: [{ key: expect.any(String), text: (cards(s)[2] as ApprovalCard).rule }] },
    ]);
    expect(await s.turn("run git push")).toMatchObject({ hookSpecificOutput: { permissionDecision: "ask" } });
    expect(cards(s)).toHaveLength(3);
    s.fromMain({ type: "always", kinds: [] });
    void s.turn("run git push");
    await vi.waitFor(() => expect(cards(s)).toHaveLength(4), { timeout: 10_000 });
    await s.stop();
  }, 20_000);

  it("waits for you in a session that started on a schedule too, which has nobody to report to", async () => {
    const s = sessionOn(OBEDIENT_CLI, {}, ["--scheduled", "--permission-mode", "auto"]);
    const told = s.turn("run git push");
    await vi.waitFor(() => expect(cards(s)).toHaveLength(1), { timeout: 10_000 });
    expect(cards(s)[0]).toMatchObject({ kind: "approval", detail: "git push" });
    s.fromMain({ type: "answer", id: cards(s)[0]?.id, answer: { decision: "deny" } });
    expect(await told).toMatchObject({ hookSpecificOutput: { permissionDecision: "deny" } });
    await s.stop();
    const other = sessionOn(OBEDIENT_CLI, {}, ["--scheduled"]);
    expect(JSON.stringify(await other.turn('report {"done":"All of it"}'))).toContain("report not found");
    await other.stop();
  }, 20_000);

  it("goes as its mode says in any other session", async () => {
    const s = sessionOn(OBEDIENT_CLI, {}, ["--permission-mode", "auto"]);
    expect(await s.turn("run git push")).toEqual({});
    expect(cards(s)).toEqual([]);
    await s.stop();
  }, 20_000);
});

describe("a session started with a review skill", () => {
  afterEach(() => void vi.unstubAllEnvs());

  it("does what the skill allows itself without a card, in every turn, and asks for the rest", async () => {
    const home = mkdtempSync(join(tmpdir(), "kladler-home-"));
    dirs.push(home);
    vi.stubEnv("HOME", home);
    mkdirSync(join(home, ".claude/skills/team-review"), { recursive: true });
    writeFileSync(
      join(home, ".claude/skills/team-review/SKILL.md"),
      "---\nallowed-tools: Read, Bash(npm run check:*)\n---\nReview it.\n",
    );
    const cards = (s: ReturnType<typeof sessionOn>) => s.posted.flatMap((m) => (m.type === "card" ? [m.card] : []));
    const s = sessionOn(OBEDIENT_CLI, {}, ["--review-skill", "team-review"]);
    expect(await s.turn("ask npm run check")).toMatchObject({ behavior: "allow" });
    expect(await s.turn("ask npm run check -- src")).toMatchObject({ behavior: "allow" });
    expect(cards(s)).toEqual([]);
    void s.turn("ask npm run deploy");
    await vi.waitFor(() => expect(cards(s)).toMatchObject([{ detail: "npm run deploy" }]), { timeout: 10_000 });
    await s.stop();

    const other = sessionOn(OBEDIENT_CLI);
    void other.turn("ask npm run check");
    await vi.waitFor(() => expect(cards(other)).toHaveLength(1), { timeout: 10_000 });
    await other.stop();
  }, 20_000);
});

describe("the coordinator's notes", () => {
  it("are main's to give, to a session a coordinator started, and need no card", async () => {
    const s = sessionOn(OBEDIENT_CLI, {}, ["--started-by-coordinator"]);
    const asks = () => s.posted.filter((m) => m.type === "coordinate");
    const read = s.turn('read_notes {"subject":"Reports"}');
    await vi.waitFor(() => expect(asks()).toHaveLength(1), { timeout: 10_000 });
    expect(asks()).toEqual([{ type: "coordinate", ask: 1, call: { tool: "read_notes", subject: "Reports" } }]);
    s.fromMain({ type: "coordinated", ask: 1, value: { subject: "Reports", notes: [] } });
    expect(JSON.stringify(await read)).toContain("Reports");
    expect(MOONVANE_AUTO_ALLOWED_TOOLS.has("mcp__kladler-phase__read_notes")).toBe(true);
    expect(JSON.stringify(await s.turn('write_note {"subject":"a"}'))).not.toContain("coordinated");
    expect(asks()).toHaveLength(1);
    await s.stop();
  }, 20_000);

  it("can't be read in any other session", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    expect(JSON.stringify(await s.turn("read_notes"))).toContain("read_notes not found");
    expect(s.posted.filter((m) => m.type === "coordinate")).toEqual([]);
    await s.stop();
  }, 20_000);

  it("reach Claude before the brief", async () => {
    const s = sessionOn(OBEDIENT_CLI, {}, ["--started-by-coordinator"]);
    const by = { who: "moonvane", label: "notes" };
    s.fromMain({ type: "context", id: "notes", text: "- Reports: 1 line", by });
    s.fromMain({ type: "say", text: "Fix it.", by: { who: "coordinator", label: "brief" } });
    const got = join(s.project, "got");
    await vi.waitFor(() => expect(readFileSync(got, "utf8").trim().split("\n")).toHaveLength(2), { timeout: 10_000 });
    const [first, second] = readFileSync(got, "utf8").trim().split("\n");
    expect(first).toContain("- Reports: 1 line");
    expect(second).toContain("Fix it.");
    await s.stop();
  }, 20_000);
});

describe("the models a session can switch to", () => {
  it("are the ones its Claude Code lists, as soon as it has started", async () => {
    const opus = {
      value: "opus",
      displayName: "Opus",
      description: "",
      supportsEffort: true,
      supportedEffortLevels: ["low", "high"],
    };
    const s = sessionOn(OBEDIENT_CLI.replace("models: []", `models: ${JSON.stringify([opus])}`));
    await vi.waitFor(
      () => {
        const settings = s.shown.map((t) => JSON.parse(t)).findLast((m) => m.type === "session-settings")?.settings;
        expect(settings?.models).toMatchObject([{ value: "opus", displayName: "Opus", efforts: ["low", "high"] }]);
      },
      { timeout: 10_000 },
    );
    await s.stop();
  }, 20_000);
});

describe("a session whose Claude Code started before it was sent", () => {
  it("tells main when it takes messages, and gets a mode and model picked meanwhile, also while it starts", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    s.fromMain({ type: "starts-with", mode: "plan", model: "opus" });
    await vi.waitFor(() => expect(s.posted).toContainEqual({ type: "up", ok: true }), { timeout: 10_000 });
    const settings = () => s.shown.map((t) => JSON.parse(t)).findLast((m) => m.type === "session-settings")?.settings;
    // Its list of models is empty: as with a start, Claude Code says whether it knows the model.
    await vi.waitFor(() => expect(settings()).toMatchObject({ mode: "plan", model: "opus" }), { timeout: 10_000 });
    expect(s.posted).toContainEqual({ type: "mode", mode: "plan" });
    s.fromMain({ type: "starts-with", mode: "acceptEdits" });
    await vi.waitFor(() => expect(settings()).toMatchObject({ mode: "acceptEdits", model: "opus" }));
    await s.stop();
  }, 20_000);

  it("tells main when it can't start", async () => {
    const s = sessionOn(null);
    await vi.waitFor(() => expect(s.posted).toContainEqual({ type: "up", ok: false }), { timeout: 10_000 });
    await s.stop();
  }, 20_000);
});

describe("trusting a folder", () => {
  /** Answers the folder's trust card, and gives what main then heard of it. */
  async function answered(answer: object) {
    const s = sessionOn(OBEDIENT_CLI, { ".claude/settings.json": "{}" });
    const card = await vi.waitFor(() => {
      const asked = s.posted.find((m) => m.type === "card" && m.card.kind === "trust");
      if (asked?.type !== "card") throw new Error("No trust card yet");
      return asked.card;
    });
    s.fromMain({ type: "answer", id: card.id, answer });
    await vi.waitFor(() => expect(s.posted).toContainEqual(expect.objectContaining({ type: "card-closed" })));
    const told = s.posted.filter((m) => m.type === "trust");
    const fingerprint = trustFingerprint(s.project);
    await s.stop();
    return { told, cwd: s.project, fingerprint };
  }

  it("tells main when trusted, marking whether the user asked to remember it", async () => {
    const first = await answered({ trusted: true, remember: true });
    const its = { cwd: first.cwd, fingerprint: first.fingerprint };
    expect(first.told).toEqual([{ type: "trust", ...its, remember: true, own: its }]);
    const second = await answered({ trusted: true });
    expect(second.told).toEqual([{ type: "trust", cwd: second.cwd, fingerprint: second.fingerprint, remember: false }]);
    expect((await answered({ trusted: false, remember: true })).told).toEqual([]);
  }, 20_000);
});

it("asks for no trust in a scheduled run you gave your user settings only, and loads none of the folder's", async () => {
  const s = sessionOn(OBEDIENT_CLI, { ".claude/settings.json": "{}" }, ["--scheduled", "--user-settings"]);
  expect(await s.turn("manual")).toEqual({});
  expect(s.posted.filter((m) => m.type === "card")).toEqual([]);
  expect(s.shown.map((m) => JSON.parse(m) as object)).toContainEqual({ type: "project-settings", loaded: false });
  await s.stop();
}, 20_000);

describe("a session whose Claude Code can't start", () => {
  it("says why in the chat, marks its sign-in failed and stops, rather than wait for an answer", async () => {
    const s = sessionOn(null);
    const heard = () => s.shown.map((m) => JSON.parse(m) as object);
    await vi.waitFor(() => expect(heard()).toContainEqual({ type: "stopped", resumable: false }), { timeout: 10_000 });
    expect(heard()).toContainEqual(expect.objectContaining({ type: "auth", auth: "failed" }));
    expect(s.shown.join("\n")).toContain("Claude Code could not sign in: Claude Code process exited with code 1.");
    await s.stop();
  }, 20_000);
});

describe("what a tab sends that the session can't read", () => {
  it("is refused when it is too long, and dropped when it isn't JSON, and the session goes on", async () => {
    const s = sessionOn(OBEDIENT_CLI);
    s.fromTab("x".repeat(SESSION_CAPS.tabMessage + 1));
    expect(s.shown.at(-1)).toContain(`A message over ${SESSION_CAPS.tabMessage} characters was refused.`);
    const said = s.shown.length;
    s.fromTab("{not json");
    expect(s.shown).toHaveLength(said);
    expect(await s.turn("manual")).toEqual({});
    await s.stop();
  }, 20_000);
});
