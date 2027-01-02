import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type HostMsg, type Report, STOPPED_WAITING } from "../../src/protocol.js";
import type { TabPort } from "../../src/runtime/pool.js";
import { COORDINATE_MS, CoordinatorCalls, reportTool, STARTED_PROMPT } from "../../src/session/coordinator.js";
import { runSession } from "../../src/session/session-host.js";

const dirs: string[] = [];
const claudeBefore = process.env.MOONVANE_CLAUDE;

afterEach(() => {
  if (claudeBefore === undefined) delete process.env.MOONVANE_CLAUDE;
  else process.env.MOONVANE_CLAUDE = claudeBefore;
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A Claude Code CLI that makes each call it is sent as a message, on MoonVane's own server, and logs all it hears. */
const CLI = `import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
const say = (m) => console.log(JSON.stringify(m));
const log = (m) => appendFileSync(process.env.MOONVANE_TEST_HEARD, JSON.stringify(m) + "\\n");
log({ pid: process.pid, argv: process.argv.slice(2), memoryOff: process.env.CLAUDE_CODE_DISABLE_AUTO_MEMORY });
let calls = 0;
let promptHook;
createInterface({ input: process.stdin }).on("line", (line) => {
  const m = JSON.parse(line);
  log(m);
  if (m.type === "control_request") {
    promptHook ??= m.request.hooks?.UserPromptSubmit?.[0].hookCallbackIds[0];
    const response = { commands: [], models: [], account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
    say({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
  } else if (m.type === "user") {
    calls += 1;
    const { content } = m.message;
    const { prompt, ...params } = JSON.parse(Array.isArray(content) ? content.at(-1).text : content);
    if (prompt) {
      const input = { hook_event_name: "UserPromptSubmit", prompt };
      const request = { subtype: "hook_callback", callback_id: promptHook, input };
      return say({ type: "control_request", request_id: "call-" + calls, request });
    }
    const message = { jsonrpc: "2.0", id: calls, method: "tools/call", params };
    const request = { subtype: "mcp_message", server_name: "moonvane-coordinator", message };
    say({ type: "control_request", request_id: "call-" + calls, request });
  }
});
`;

/** A session as Claude asks for it. */
const WANTED = {
  name: "#4211 Date filter",
  brief: "Fix the date filter on the report list, with a test.",
  folder: "/code/shop-web",
  branch: "lanes/4211-date-filter",
  owns: "reports/filters",
};

type Heard = {
  type?: string;
  pid?: number;
  argv?: string[];
  memoryOff?: string;
  request?: { subtype: string; sdkMcpServers?: string[]; systemPrompt?: unknown };
  response?: { request_id: string; response?: { mcp_response?: { result?: unknown }; hookSpecificOutput?: unknown } };
};

/** A coordinator's host in a folder with its own settings; the test plays main and the window. */
function coordinator(args: string[] = []) {
  const dir = mkdtempSync(join(tmpdir(), "core-coordinator-"));
  dirs.push(dir);
  const project = join(dir, "shop-web");
  mkdirSync(join(project, ".claude"), { recursive: true });
  writeFileSync(join(project, "CLAUDE.md"), "Run everything.");
  writeFileSync(join(project, ".claude", "settings.json"), "{}");
  const file = join(dir, "heard");
  writeFileSync(file, "");
  process.env.MOONVANE_TEST_HEARD = file;
  process.env.MOONVANE_CLAUDE = join(dir, "claude.mjs");
  writeFileSync(process.env.MOONVANE_CLAUDE, CLI);

  const posted: HostMsg[] = [];
  const shown: string[] = [];
  let fromMain: (e: { data: unknown; ports?: TabPort[] }) => void = () => undefined;
  let fromWindow: (e: { data: unknown }) => void = () => undefined;
  const stopped = new AbortController();
  const done = runSession({
    argv: ["--coordinator", ...args],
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
  const on = ((event: string, fn: () => void) => {
    if (event === "message") fromWindow = fn;
  }) as TabPort["on"];
  fromMain({
    data: { type: "tab" },
    ports: [{ postMessage: (text) => void shown.push(text), on, start: () => undefined }],
  });
  // Without what comes after the last line's end: a long line can be read while only its start is written.
  const heard = () =>
    readFileSync(file, "utf8")
      .split("\n")
      .slice(0, -1)
      .map((l) => JSON.parse(l) as Heard);
  const send = (msg: object) => fromWindow({ data: JSON.stringify(msg) });
  return {
    posted,
    shown,
    heard,
    send,
    answer: (msg: object) => fromMain({ data: msg }),
    /** Has Claude call a tool of MoonVane's; what the call gave it once main has answered, by `calls`' count. */
    call: (name: string, input: object = {}) => {
      send({ type: "send", text: JSON.stringify({ name, arguments: input }) });
    },
    result: (n: number) =>
      heard().find((m) => m.response?.request_id === `call-${n}`)?.response?.response?.mcp_response?.result,
    asks: () => posted.filter((m) => m.type === "coordinate"),
    stop: async () => {
      stopped.abort();
      await done;
      // The fake Claude Code ends just after its host. A line it still logs while its folder is deleted makes that fail,
      // and `rmSync`'s retries don't help: they never empty the folder again.
      const pid = heard()[0]?.pid;
      if (pid) await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 10_000 });
      delete process.env.MOONVANE_TEST_HEARD;
    },
  };
}

describe("a coordinator's calls", () => {
  it("end with an error when main doesn't answer, and a late answer changes nothing", async () => {
    let expire = () => undefined as void;
    const clock = {
      now: () => 0,
      setTimeout: (fn: () => void, ms: number) => {
        expect(ms).toBe(COORDINATE_MS);
        expire = fn;
        return 1;
      },
      clearTimeout: () => undefined,
    };
    const calls = new CoordinatorCalls(() => undefined, clock);
    const answer = calls.ask({ tool: "list_sessions" });
    expire();
    calls.answer({ type: "coordinated", ask: 1, value: { sessions: [] } });
    expect(await answer).toEqual({ type: "coordinated", ask: 1, error: "MoonVane didn't answer in time." });
  });

  it("wait as long as the user takes when they propose sessions", async () => {
    const setTimeout = vi.fn();
    const calls = new CoordinatorCalls(() => undefined, { now: () => 0, setTimeout, clearTimeout: vi.fn() });
    const answer = calls.ask({ tool: "start_sessions", sessions: [] });
    expect(setTimeout).not.toHaveBeenCalled();
    calls.answer({ type: "coordinated", ask: 1, value: { sessions: [] } });
    expect(await answer).toEqual({ type: "coordinated", ask: 1, value: { sessions: [] } });
  });
});

describe("a coordinator's host", () => {
  it("has none of Claude Code's tools, settings or trust question, and only its own server", async () => {
    const host = coordinator(["--permission-mode", "acceptEdits"]);
    await vi.waitFor(() => expect(host.heard().length).toBeGreaterThan(1), { timeout: 10_000 });
    const [start, ...rest] = host.heard();
    const argv = start?.argv ?? [];
    const value = (flag: string) =>
      argv.find((a) => a.startsWith(`${flag}=`))?.slice(flag.length + 1) ?? argv[argv.indexOf(flag) + 1];
    expect(argv.some((a) => a.split("=")[0] === "--tools")).toBe(true);
    expect(value("--tools")).toBe("");
    expect(value("--allowedTools")).toBe("mcp__moonvane-coordinator");
    expect(value("--permission-mode")).toBe("dontAsk");
    expect(value("--setting-sources")).toBe("");
    expect(value("--model")).toBe("sonnet");
    expect(value("--effort")).toBe("low");
    expect(argv).toContain("--strict-mcp-config");
    expect(start?.memoryOff).toBe("1");
    expect(argv).not.toContain("--permission-prompt-tool");
    const initialize = rest.find((m) => m.request?.subtype === "initialize")?.request;
    expect(initialize?.sdkMcpServers).toEqual(["moonvane-coordinator"]);
    expect(JSON.stringify(initialize?.systemPrompt)).toContain("You are a coordinator in MoonVane");
    expect(JSON.stringify(initialize?.systemPrompt)).toContain("take back what you told a session");
    expect(JSON.stringify(initialize?.systemPrompt)).toContain("Never tell a session to merge");
    expect(host.posted.some((m) => m.type === "card")).toBe(false);
    await host.stop();
  }, 20_000);

  it("keeps the model a resumed one had, and starts it at low effort", async () => {
    const host = coordinator(["--resume", "11111111-2222-3333-4444-555555555555"]);
    await vi.waitFor(() => expect(host.heard()).not.toEqual([]), { timeout: 10_000 });
    const argv = host.heard()[0]?.argv?.join(" ") ?? "";
    expect(argv).not.toContain("--model");
    expect(argv).toMatch(/--effort[= ]low/);
    await host.stop();
  }, 20_000);

  it("starts on the model and effort it is told, and says its own settings in the session menu", async () => {
    const host = coordinator(["--model", "opus", "--effort", "high"]);
    await vi.waitFor(() => expect(host.heard()).not.toEqual([]), { timeout: 10_000 });
    expect(host.heard()[0]?.argv?.join(" ")).toMatch(/--model[= ]opus/);
    const hello = JSON.parse(host.shown[0] ?? "{}") as { settings?: unknown };
    expect(hello.settings).toMatchObject({ model: "opus", effort: "high", mode: "dontAsk", coordinator: true });

    host.send({ type: "set-mode", mode: "acceptEdits" });
    await vi.waitFor(() => expect(host.shown.join("\n")).toContain("A coordinator has no tool to ask you about"));
    await host.stop();
  }, 20_000);

  it("gives Claude with each message how the sessions stand and what it hadn't heard, or that main couldn't say", async () => {
    const host = coordinator();
    const context = (n: number) => {
      const output = host.heard().find((m) => m.response?.request_id === `call-${n}`)?.response?.response;
      return (output?.hookSpecificOutput as { additionalContext: string } | undefined)?.additionalContext;
    };
    host.send({ type: "send", text: JSON.stringify({ prompt: "Where are we?" }) });
    await vi.waitFor(() => expect(host.asks()).toHaveLength(1), { timeout: 10_000 });
    expect(host.asks()).toEqual([{ type: "coordinate", ask: 1, call: { tool: "catch_up" } }]);
    const now = { folders: ["/code/shop-web"], sessions: [{ id: "9f2c41d7", state: "idle" }] };
    host.answer({ type: "coordinated", ask: 1, value: { now, news: "09:30 #4211 is pushed" } });
    await vi.waitFor(() => expect(context(1)).toContain(`${JSON.stringify(now)}\n\nWhat happened`));
    expect(context(1)).toMatch(/:\n09:30 #4211 is pushed$/);

    host.send({ type: "send", text: JSON.stringify({ prompt: "And now?" }), now: true });
    await vi.waitFor(() => expect(host.asks()).toHaveLength(2));
    host.answer({ type: "coordinated", ask: 2, error: "Sessions are not ready yet." });
    await vi.waitFor(() => expect(context(2)).toContain("Sessions are not ready yet. Call `list_sessions`"));
    host.send({ type: "send", text: JSON.stringify({ prompt: "And now?" }), now: true });
    await vi.waitFor(() => expect(host.asks()).toHaveLength(3));
    host.answer({ type: "coordinated", ask: 3, value: { now: null, news: null } });
    await vi.waitFor(() => expect(context(3)).toMatch(/too much to put here\. Call `list_sessions`[^\n]*$/));
    await host.stop();
  }, 20_000);

  it("asks main for the sessions and gives Claude what main answers", async () => {
    const host = coordinator();
    host.call("list_sessions");
    await vi.waitFor(() => expect(host.asks()).toHaveLength(1), { timeout: 10_000 });
    host.call("read_session", { id: "2" });
    await vi.waitFor(() => expect(host.asks()).toHaveLength(2));
    expect(host.asks()).toEqual([
      { type: "coordinate", ask: 1, call: { tool: "list_sessions" } },
      { type: "coordinate", ask: 2, call: { tool: "read_session", id: "2" } },
    ]);

    // Out of order: each answer goes to the call that asked for it.
    host.answer({ type: "coordinated", ask: 2, value: { name: "#4211 Date filter" } });
    host.answer({ type: "coordinated", ask: 1, value: { sessions: [] } });
    await vi.waitFor(() => expect(host.result(1)).toBeDefined());
    expect(host.result(1)).toEqual({ content: [{ type: "text", text: '{"sessions":[]}' }] });
    expect(host.result(2)).toEqual({ content: [{ type: "text", text: '{"name":"#4211 Date filter"}' }] });
    await host.stop();
  }, 20_000);

  it("asks main to note a word, to list them and to message a session under one", async () => {
    const host = coordinator();
    const message = { session: "3b60ae15", text: "Build on #4211.", word: "0a1b2c3d", summary: "Told #4215." };
    host.call("note_word", { quote: "#4211 goes first" });
    await vi.waitFor(() => expect(host.asks()).toHaveLength(1), { timeout: 10_000 });
    host.call("list_words");
    await vi.waitFor(() => expect(host.asks()).toHaveLength(2));
    host.call("message_session", message);
    await vi.waitFor(() => expect(host.asks()).toHaveLength(3));
    expect(host.asks().map((m) => m.type === "coordinate" && m.call)).toEqual([
      { tool: "note_word", quote: "#4211 goes first" },
      { tool: "list_words" },
      { tool: "message_session", ...message },
    ]);
    host.answer({ type: "coordinated", ask: 3, error: "You have no word 0a1b2c3d." });
    await vi.waitFor(() => expect(host.result(3)).toBeDefined());
    expect(host.result(3)).toEqual({ content: [{ type: "text", text: "You have no word 0a1b2c3d." }], isError: true });
    // Without a word main isn't even asked.
    host.call("message_session", { ...message, word: undefined });
    await vi.waitFor(() => expect(host.result(4)).toMatchObject({ isError: true }));
    expect(host.asks()).toHaveLength(3);
    await host.stop();
  }, 20_000);

  it("asks main to pass a question on, with a rule only when Claude suggests one", async () => {
    const host = coordinator();
    const passed = {
      session: "3b60ae15",
      question: "Should I add it?",
      why: "nothing you said covers a new dependency",
    };
    host.call("pass_on", passed);
    await vi.waitFor(() => expect(host.asks()).toHaveLength(1), { timeout: 10_000 });
    host.call("pass_on", { ...passed, rule: "Add a dependency a session asks for" });
    await vi.waitFor(() => expect(host.asks()).toHaveLength(2));
    expect(host.asks().map((m) => m.type === "coordinate" && m.call)).toEqual([
      { tool: "pass_on", ...passed, rule: "" },
      { tool: "pass_on", ...passed, rule: "Add a dependency a session asks for" },
    ]);
    await host.stop();
  }, 20_000);

  it("gives main the pictures of a message, tells Claude their numbers, and names them for the sessions", async () => {
    const host = coordinator();
    const images = [{ mimeType: "image/png", data: "aGk=" }];
    const text = JSON.stringify({ prompt: "The filter is wrong." });
    host.send({ type: "send", text, images });
    await vi.waitFor(() => expect(host.asks()).toHaveLength(1), { timeout: 10_000 });
    // Before Claude asks: main gives the numbers with what it answers then.
    const said = host.posted.findIndex((m) => m.type === "sent");
    expect(host.posted[said]).toEqual({ type: "sent", text, images });
    expect(said).toBeLessThan(host.posted.findIndex((m) => m.type === "coordinate"));
    const pictures = "Image 1, with “The filter is wrong.”";
    host.answer({ type: "coordinated", ask: 1, value: { now: null, news: null, pictures } });
    await vi.waitFor(() => expect(JSON.stringify(host.heard())).toContain(`person's pictures:\\n${pictures}`));
    host.call("start_sessions", { sessions: [{ ...WANTED, images: [1] }] });
    await vi.waitFor(() => expect(host.asks()).toHaveLength(2));
    expect(host.asks()[1]).toMatchObject({ call: { sessions: [{ ...WANTED, images: [1] }] } });
    await host.stop();
  }, 20_000);

  it("shows a proposal until main starts it, whatever a window answers, then gives Claude what started", async () => {
    const host = coordinator();
    host.call("start_sessions", { sessions: [WANTED] });
    await vi.waitFor(() => expect(host.asks()).toHaveLength(1), { timeout: 10_000 });
    expect(host.asks()).toEqual([{ type: "coordinate", ask: 1, call: { tool: "start_sessions", sessions: [WANTED] } }]);
    const card = { id: "p1", kind: "proposal", mode: null, model: null, sessions: [WANTED] };
    host.answer({ type: "proposed", ask: 1, card });
    host.send({ type: "answer", id: "p1", answer: { start: [WANTED.brief] } });
    host.answer({ type: "answer", id: "p1", answer: { start: [WANTED.brief] } });
    host.answer({ type: "proposed", ask: 1, card: { ...card, problem: "There is already a branch lanes/4211." } });
    const cards = () => host.posted.filter((m) => m.type === "card" || m.type === "card-closed");
    expect(cards()).toEqual([
      { type: "card", card },
      { type: "card", card: { ...card, problem: "There is already a branch lanes/4211." } },
    ]);
    expect(host.result(1)).toBeUndefined();

    host.answer({ type: "started", id: "p1", start: ["Fix it, with a test."] });
    expect(cards().at(-1)).toEqual({
      type: "card-closed",
      id: "p1",
      outcome: { answer: { start: ["Fix it, with a test."] } },
    });
    host.answer({ type: "coordinated", ask: 1, value: { sessions: [{ id: "2" }] } });
    await vi.waitFor(() => expect(host.result(1)).toBeDefined());
    expect(host.result(1)).toEqual({ content: [{ type: "text", text: '{"sessions":[{"id":"2"}]}' }] });
    await host.stop();
  }, 20_000);

  it("cancels a proposal when the turn is stopped, also one main shows only after that", async () => {
    const host = coordinator();
    const card = { id: "p1", kind: "proposal", mode: null, model: null, sessions: [] };
    const cancelled = { type: "card-closed", id: "p1", outcome: { cancelled: STOPPED_WAITING } };
    host.call("start_sessions", { sessions: [WANTED] });
    await vi.waitFor(() => expect(host.asks()).toHaveLength(1), { timeout: 10_000 });
    host.answer({ type: "proposed", ask: 1, card });
    host.send({ type: "interrupt" });
    expect(host.posted.filter((m) => m.type === "card-closed")).toEqual([cancelled]);
    host.answer({ type: "proposed", ask: 1, card: { ...card, problem: "Too late" } });
    expect(host.posted.filter((m) => m.type === "card")).toHaveLength(1);
    expect(host.posted.filter((m) => m.type === "card-closed")).toEqual([cancelled, cancelled]);
    await host.stop();
  }, 20_000);

  const MANIFEST = {
    question: "Both changed the manifest. Which one rebases on the other?",
    header: "Manifest",
    options: [
      { label: "#4220 first, #4215 rebases", description: "The upgrade lands as it is." },
      { label: "Leave both", description: "Neither changes." },
    ],
  };
  const cardsOf = (host: ReturnType<typeof coordinator>) =>
    host.posted.flatMap((m) => (m.type === "card" ? [m.card] : []));

  it("puts a question of Claude's own on a card, and asks main only for what you answered on that card", async () => {
    const host = coordinator();
    host.call("ask_user", MANIFEST);
    await vi.waitFor(() => expect(cardsOf(host)).toHaveLength(1), { timeout: 10_000 });
    const [card] = cardsOf(host);
    expect(card).toEqual({
      ...{ id: card?.id, kind: "question", coordinator: true },
      questions: [{ ...MANIFEST, multiSelect: false }],
    });
    expect(host.asks()).toEqual([]);

    const answers = { [MANIFEST.question]: "#4220 first, #4215 rebases" };
    host.send({ type: "answer", id: card?.id, answer: { answers } });
    await vi.waitFor(() => expect(host.asks()).toHaveLength(1));
    expect(host.asks()).toEqual([{ type: "coordinate", ask: 1, call: { tool: "ask_user", card: card?.id } }]);
    // Main has the answer itself by then.
    const at = (type: HostMsg["type"]) => host.posted.findIndex((m) => m.type === type);
    expect(host.posted[at("card-closed")]).toEqual({
      type: "card-closed",
      id: card?.id,
      outcome: { answer: { answers } },
    });
    expect(at("card-closed")).toBeLessThan(at("coordinate"));

    const value = { answeredAt: 1, word: "0a1b2c3d", answer: "#4220 first, #4215 rebases" };
    host.answer({ type: "coordinated", ask: 1, value });
    await vi.waitFor(() => expect(host.result(1)).toBeDefined());
    expect(host.result(1)).toEqual({ content: [{ type: "text", text: JSON.stringify(value) }] });
    await host.stop();
  }, 20_000);

  it("tells Claude that you stopped it instead of answering, and asks main for nothing", async () => {
    const host = coordinator();
    host.call("ask_user", MANIFEST);
    await vi.waitFor(() => expect(cardsOf(host)).toHaveLength(1), { timeout: 10_000 });
    host.send({ type: "interrupt" });
    await vi.waitFor(() => expect(host.result(1)).toBeDefined());
    expect(host.result(1)).toEqual({ content: [{ type: "text", text: STOPPED_WAITING }], isError: true });
    expect(host.asks()).toEqual([]);
    await host.stop();
  }, 20_000);

  it("shows no question with one option, with five, with the same one twice or without words", async () => {
    const host = coordinator();
    const [first, last] = MANIFEST.options;
    const option = (label: string) => ({ label, description: "" });
    const bad = [
      { ...MANIFEST, options: [first] },
      { ...MANIFEST, options: ["1", "2", "3", "4", "5"].map(option) },
      { ...MANIFEST, options: [first, last, option(` ${last?.label}`)] },
      { ...MANIFEST, options: [first, option(" ")] },
      { ...MANIFEST, question: " " },
      { ...MANIFEST, header: "" },
    ];
    for (const question of bad) host.call("ask_user", question);
    for (const n of bad.keys())
      await vi.waitFor(() => expect(host.result(n + 1)).toMatchObject({ isError: true }), { timeout: 10_000 });
    expect(cardsOf(host)).toEqual([]);
    await host.stop();
  }, 20_000);

  it("gives Claude main's refusal as a tool error, and takes nothing else for an answer", async () => {
    const err = vi.spyOn(process.stderr, "write").mockReturnValue(true);
    const host = coordinator();
    host.call("read_session", { id: "9" });
    await vi.waitFor(() => expect(host.asks()).toHaveLength(1), { timeout: 10_000 });
    host.answer({ type: "coordinated", ask: 1, value: "not a value" });
    host.answer({ type: "coordinated", ask: "1", value: {} });
    host.answer({ type: "feed", ask: 1, value: {} });
    host.answer({ type: "coordinated", ask: 1, error: "No session 9 in this repository." });
    await vi.waitFor(() => expect(host.result(1)).toBeDefined());
    expect(host.result(1)).toEqual({
      content: [{ type: "text", text: "No session 9 in this repository." }],
      isError: true,
    });
    await host.stop();
    err.mockRestore();
  }, 20_000);
});

describe("a session's report", () => {
  it("is the main agent's to make, not a subagent's", async () => {
    const reports: Report[] = [];
    const report = { done: "The export", left: "", learned: "", asks: undefined };
    const { handler } = reportTool(
      (r) => reports.push(r),
      (id) => (id === "toolu_sub" ? { kind: "subagent", id: "t1" } : { kind: "main" }),
    );
    expect(await handler(report, { toolUseId: "toolu_sub" })).toMatchObject({ isError: true });
    expect(reports).toEqual([]);
    expect(await handler(report, { toolUseId: "toolu_main" })).not.toHaveProperty("isError");
    expect(reports).toEqual([report]);
  });

  it("carries a question with its answers, and says why one that can't be shown wasn't sent", async () => {
    const reports: Report[] = [];
    const { handler } = reportTool(
      (r) => reports.push(r),
      () => ({ kind: "main" }),
    );
    const asks = { question: "Change both?", answers: ["Yes, change both", "No, leave them"], stuck: true };
    const report = { done: "The export", left: "", learned: "", asks };
    expect(await handler(report, {})).not.toHaveProperty("isError");
    expect(reports).toEqual([report]);
    const refused = await handler({ ...report, asks: { ...asks, answers: ["/clear"] } }, {});
    expect(refused).toMatchObject({ isError: true, content: [{ text: expect.stringContaining("`asks`") }] });
    expect(reports).toHaveLength(1);
  });

  it("tells coordinator-started sessions they still open surfaces by default", () => {
    expect(STARTED_PROMPT).toContain("not a subagent");
    expect(STARTED_PROMPT).toContain("`surface_open`");
  });
});
