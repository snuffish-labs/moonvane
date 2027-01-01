import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { UIMessage } from "@tanstack/ai";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { historyPreview, listHistory } from "../../src/conversation/history.js";
import { type HostMsg, type Noted, SAID_FLAG, type SubagentInfo } from "../../src/protocol.js";
import type { HostPort } from "../../src/runtime/pool.js";
import { runSession } from "../../src/session/session-host.js";
import { readStage, summarizeSurfaceHistory } from "../../src/surfaces/history-store.js";
import { TranscriptFile } from "../fixtures/transcript.js";

// Before the imports above run: core reads the home folder as it loads.
const before = vi.hoisted(() => {
  const { HOME, MOONVANE_CLAUDE } = process.env;
  process.env.HOME = `${process.env.TMPDIR ?? "/tmp"}/moonvane-rewind-${process.pid}`;
  return { HOME, MOONVANE_CLAUDE };
});
const home = process.env.HOME ?? "";
const dir = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-rewind-")));
const project = join(dir, "project");

/**
 * A Claude Code CLI that keeps its conversation in a transcript as the real one does, and answers every message.
 * "hang" is never answered, "die" ends it, "close <id>" closes a surface, "approve" leaves plan mode as an approved plan does, and surface DSL is opened or patched
 * with the surface tools before the answer. Each answer takes 1,000 tokens and a dollar, on top of what the transcript says the session cost before. "checklist {…}" and "note_choice {…}" call that tool. With a file "slow" in the home folder it takes a while to get ready. With a file "slow-write" it takes a while over each write to the transcript.
 */
const CLI = `import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, writeSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline";
const argv = process.argv.slice(2);
const value = (flag) => argv.find((a) => a.startsWith(flag + "="))?.slice(flag.length + 1) ?? (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
const folder = process.env.HOME + "/.claude/projects/" + process.cwd().replace(/[^a-zA-Z0-9]/g, "-");
mkdirSync(folder, { recursive: true });
const from = value("--resume");
const id = argv.includes("--fork-session") || !from ? randomUUID() : from;
let mode = value("--permission-mode");
appendFileSync(process.env.HOME + "/starts", JSON.stringify({ from, mode, model: value("--model") }) + "\\n");
const entries = from ? readFileSync(folder + "/" + from + ".jsonl", "utf8").trim().split("\\n").filter((l) => l.endsWith("}")).map((l) => JSON.parse(l)) : [];
let cost = entries.findLast((e) => e.type === "cost-state")?.totalCostUSD ?? 0;
const say = (m) => console.log(JSON.stringify(m));
// A copy has nothing in its own transcript yet.
let saved = id === from ? entries.length : 0;
const keep = (type, uuid, message) => {
  entries.push({ type, uuid, parentUuid: entries.findLast((e) => e.message)?.uuid ?? null, isSidechain: false, cwd: process.cwd(), timestamp: new Date().toISOString(), message });
  // Added to and never written anew: emptied for a moment, the session would not be found by who reads it then.
  const file = openSync(folder + "/" + id + ".jsonl", "a");
  if (existsSync(process.env.HOME + "/slow-write")) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  writeSync(file, entries.slice(saved).map((e) => JSON.stringify({ ...e, sessionId: id })).join("\\n") + "\\n");
  closeSync(file);
  saved = entries.length;
};
let toolDone = null;
const useTool = (name, args, server_name = "kladler_ui") => {
  const message = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } };
  say({ type: "control_request", request_id: randomUUID(), request: { subtype: "mcp_message", server_name, message } });
  return new Promise((resolve) => { toolDone = resolve; });
};
createInterface({ input: process.stdin }).on("line", async (line) => {
  const m = JSON.parse(line);
  if (m.type === "control_response") return toolDone?.();
  if (m.type === "control_request" && m.request.subtype === "get_context_usage") {
    say({ type: "control_response", response: { subtype: "error", request_id: m.request_id, error: "unknown" } });
  } else if (m.type === "control_request") {
    const models = [{ value: "sonnet", displayName: "Sonnet", description: "" }];
    if (m.request.subtype === "set_permission_mode") mode = m.request.mode;
    const response = { commands: [], models, account: { tokenSource: "CLAUDE_CODE_OAUTH_TOKEN" } };
    if (existsSync(process.env.HOME + "/slow")) await new Promise((r) => setTimeout(r, 500));
    say({ type: "control_response", response: { subtype: "success", request_id: m.request_id, response } });
  } else if (m.type === "user") {
    if (m.message.content === "approve") mode = "acceptEdits";
    say({ type: "system", subtype: "init", permissionMode: mode, apiKeySource: "none", session_id: id, model: "opus" });
    keep("user", m.uuid, m.message);
    if (m.message.content === "hang") return;
    if (m.message.content === "die") process.exit(1);
    if (m.message.content.startsWith("close ")) await useTool("surface_close", { id: m.message.content.slice(6) });
    const tool = /^(surface|patch) "/.exec(m.message.content)?.[1];
    if (tool) {
      const call = { id: randomUUID(), name: tool === "surface" ? "surface_open" : "surface_patch", input: { dsl: m.message.content } };
      await useTool(call.name, call.input);
      keep("assistant", randomUUID(), { id: randomUUID(), role: "assistant", model: "opus", content: [{ ...call, type: "tool_use", name: "mcp__kladler_ui__" + call.name }] });
      keep("user", randomUUID(), { role: "user", content: [{ type: "tool_result", tool_use_id: call.id, content: "ok" }] });
    }
    const [, own, input] = /^(checklist|note_choice) (.*)$/.exec(m.message.content) ?? [];
    if (own) await useTool(own, JSON.parse(input), "moonvane-checklist");
    const message = { id: randomUUID(), role: "assistant", model: "opus", content: [{ type: "text", text: "Answer to " + m.message.content }] };
    const uuid = randomUUID();
    keep("assistant", uuid, message);
    say({ type: "assistant", uuid, message, parent_tool_use_id: null, session_id: id });
    cost += 1;
    const modelUsage = { opus: { inputTokens: cost * 100, outputTokens: 0, cacheReadInputTokens: cost * 900, cacheCreationInputTokens: 0 } };
    entries.push({ type: "cost-state", totalCostUSD: cost, modelUsage });
    keep("mode", randomUUID());
    say({ type: "result", subtype: "success", result: "", session_id: id, total_cost_usd: cost, duration_ms: 1, usage: {}, modelUsage });
  }
});
`;

type Start = { from?: string; mode?: string; model?: string };
const starts = (): Start[] =>
  existsSync(join(home, "starts"))
    ? readFileSync(join(home, "starts"), "utf8")
        .trim()
        .split("\n")
        .map((l) => JSON.parse(l) as Start)
    : [];

type SurfaceEvent = { id: string; surface?: unknown; data?: unknown; previousReply?: unknown };
type Shown = {
  type: string;
  checklist?: Noted[];
  messages?: UIMessage[];
  subagents?: SubagentInfo[];
  subagent?: SubagentInfo;
  chunk?: { type: string; name?: string; value?: SurfaceEvent; messages?: UIMessage[] };
};

function session(argv: string[] = []) {
  const main = new EventEmitter();
  const tab = new EventEmitter();
  const stopped = new AbortController();
  const posted: HostMsg[] = [];
  const shown: Shown[] = [];
  const host: HostPort = { postMessage: (msg) => posted.push(msg), on: (e, fn) => main.on(e, fn) };
  const done = runSession({
    argv,
    cwd: project,
    pageOrigin: "app://kladler",
    liveKey: "",
    signIn: { token: "test-token" },
    host,
    stdout: () => undefined,
    stderr: () => undefined,
    installProcessHandlers: false,
    signal: stopped.signal,
    onExit: () => undefined,
  });
  const tabPort = {
    postMessage: (text: string) => shown.push(JSON.parse(text) as Shown),
    on: (e: string, fn: (...a: never[]) => void) => tab.on(e, fn as never),
    start: () => undefined,
  };
  main.emit("message", { data: { type: "tab" }, ports: [tabPort] });
  const send = (msg: object) => tab.emit("message", { data: JSON.stringify(msg) });
  /** The chat, as the last full copy a tab got shows it. */
  const messages = (): UIMessage[] => {
    const copy = shown.findLast((m) => m.messages || m.chunk?.messages);
    return copy?.messages ?? copy?.chunk?.messages ?? [];
  };
  const words = () =>
    messages()
      .map((m) => m.parts.map((p) => (p.type === "text" ? p.content : "")).join(""))
      .filter(Boolean);
  /** The user's newest message that says `text`. */
  const idOf = (text: string) =>
    messages().findLast((m) => m.role === "user" && m.parts.some((p) => "content" in p && p.content === text))?.id;
  /** The `$data` of each open surface, as a tab that started over at the last hello has it. */
  const surfaces = () => {
    const open: Record<string, unknown> = {};
    for (const { chunk } of shown.slice(shown.findLastIndex((m) => m.type === "hello"))) {
      if (!chunk?.name?.startsWith("moonvane.surface.") || !chunk.value) continue;
      if (chunk.name.endsWith(".close")) delete open[chunk.value.id];
      else open[chunk.value.id] = chunk.value.data;
    }
    return open;
  };
  /** The subagents by id, as a tab that started over at the last hello has them. */
  const agents = () => {
    const since = shown.slice(shown.findLastIndex((m) => m.type === "hello"));
    return new Map(
      since.flatMap((m) => [...(m.subagents ?? []), ...(m.subagent ? [m.subagent] : [])]).map((a) => [a.id, a]),
    );
  };
  /** The checklist a tab that started over at the last hello has, each part under what the user wrote before it. */
  const checklist = () => {
    const since = shown.slice(shown.findLastIndex((m) => m.type === "hello"));
    const noted = since.findLast((m) => m.checklist)?.checklist ?? [];
    const wordsOf = (id: string) => {
      const part = messages().find((m) => m.id === id)?.parts[0];
      return part?.type === "text" ? part.content : undefined;
    };
    return noted.map((n) => ({
      after: wordsOf(n.message)?.split(" ")[0],
      ...(n.items && { items: n.items.map((i) => `${i.text} ${i.status}`) }),
      choices: n.choices.map((c) => c.choice),
    }));
  };
  const wait = (check: () => void) => vi.waitFor(check, { timeout: 10_000 });
  /** Has Claude answer what `ask` sends, and waits for the turn's end. */
  const turnOf = async (ask: () => void) => {
    const idle = () => posted.filter((m) => m.type === "idle").length;
    const next = idle() + 1;
    ask();
    await wait(() => expect(idle()).toBe(next));
  };
  return {
    posted,
    /** The user messages, each with who wrote it when that isn't the user. */
    said: () =>
      messages().flatMap((m) =>
        m.role === "user" ? [[m.parts[0]?.type === "text" && m.parts[0].content, m.metadata?.[SAID_FLAG]]] : [],
      ),
    sayTurn: (text: string, by: object) => turnOf(() => main.emit("message", { data: { type: "say", text, by } })),
    shown,
    words,
    surfaces,
    checklist,
    agents,
    send,
    wait,
    ids: () => posted.flatMap((m) => (m.type === "session" ? [m.id] : [])),
    turn: (text: string) => turnOf(() => send({ type: "send", text })),
    rewind: (text: string) => send({ type: "rewind", messageId: idOf(text) }),
    remove: (text: string) => send({ type: "remove-turn", messageId: idOf(text) }),
    putBack: () => send({ type: "put-back" }),
    idOf,
    /** Waits until Claude Code has started `times` times and is ready. */
    started: (times: number) =>
      wait(() => {
        expect(starts()).toHaveLength(times);
        const sinceHello = shown.slice(shown.findLastIndex((m) => m.type === "hello"));
        expect(sinceHello.some((m) => m.type === "auth")).toBe(true);
      }),
    stop: async () => {
      stopped.abort();
      await done;
    },
  };
}

// The Claude Code of a test is killed, not waited for, so it can still be writing in them. rmSync's own retries don't
// look for what it wrote since, so each try is a whole delete.
const clear = (dirs: string[]) =>
  vi.waitFor(() => {
    for (const d of dirs) rmSync(d, { recursive: true, force: true });
  });

beforeEach(async () => {
  await clear([home, project]);
  for (const d of [home, project]) mkdirSync(d, { recursive: true });
  process.env.MOONVANE_CLAUDE = join(dir, "claude.mjs");
  writeFileSync(process.env.MOONVANE_CLAUDE, CLI);
});

afterAll(async () => {
  for (const [name, value] of Object.entries(before)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await clear([home, dir]);
});

describe("a rewind", () => {
  it("cuts the chat and Claude's conversation before the message, and goes on from there with the same model", async () => {
    const s = session();
    for (const text of ["one", "two", "three"]) await s.turn(text);
    s.send({ type: "set-model", model: "sonnet" });
    await s.wait(() => expect(JSON.stringify(s.shown.at(-1))).toContain('"model":"sonnet"'));

    s.rewind("two");
    // The second click of a double click.
    s.rewind("two");
    await s.wait(() => expect(starts()).toHaveLength(2));
    const [first] = s.ids();
    const now = s.ids().at(-1);
    expect(now).not.toBe(first);
    // Known before anything new is sent, so a restart of the session goes on there too.
    expect(starts()[1]).toEqual({ from: now, model: "sonnet" });
    expect(s.words()).toEqual(["one", "Answer to one", expect.stringMatching(/^Rewound to before “two”\./)]);

    await s.turn("instead");
    expect(s.words().slice(-2)).toEqual(["instead", "Answer to instead"]);
    // The rewound-away Claude Code ended, and that isn't the session's end.
    expect(s.shown.some((m) => m.type === "stopped")).toBe(false);
    const saved = readFileSync(
      join(home, ".claude/projects", project.replace(/[^a-zA-Z0-9]/g, "-"), `${now}.jsonl`),
      "utf8",
    );
    expect(saved).toContain("instead");
    expect(saved).not.toContain("three");
    await s.stop();
  }, 30_000);

  it("says which message Claude begins on, and what the message is called in the copy", async () => {
    const s = session();
    for (const text of ["one", "two"]) await s.turn(text);
    const begun = () => s.posted.flatMap((m) => (m.type === "begins" ? [m.id] : []));
    const [one, two] = begun();
    expect(begun()).toHaveLength(2);
    expect(s.idOf("two")).toBe(two);

    s.rewind("two");
    await s.started(2);
    const copied = s.posted.flatMap((m) => (m.type === "copied" ? m.ids : []));
    const now = s.idOf("one");
    expect(now).not.toBe(one);
    expect(copied).toContainEqual([one, now]);
    await s.stop();
  }, 30_000);

  it("can go further back before anything new is sent, and to an empty chat before the first message", async () => {
    const s = session();
    // The same words twice, so a search by place in the uncut conversation would find the wrong one.
    for (const text of ["one", "again", "again"]) await s.turn(text);
    s.rewind("again");
    await s.started(2);
    await s.wait(() => expect(s.words().at(-1)).toContain("Rewound"));
    s.rewind("again");
    await s.started(3);
    expect(starts()[2]?.from).toBe(s.ids().at(-1));
    expect(s.words()).toEqual(["one", "Answer to one", expect.stringContaining("Rewound")]);

    s.rewind("one");
    await s.started(4);
    expect(starts()[3]?.from).toBeUndefined();
    expect(s.ids().at(-1)).toBeNull();
    expect(s.words()).toEqual([expect.stringContaining("Rewound")]);
    await s.stop();
  }, 30_000);

  it("opens the surfaces that were open at the message again, as they were then", async () => {
    const s = session();
    const open = 'surface "plan" wait=false { text "Plan" }';
    await s.turn(open);
    await s.turn('patch "plan" { data /step = 1 }');
    await s.turn('patch "plan" { data /step = 2 }');
    await s.turn('surface "late" wait=false { text "Late" }');
    await s.turn("last");
    expect(s.surfaces()).toEqual({ plan: { step: 2 }, late: {} });

    s.rewind('surface "late" wait=false { text "Late" }');
    await s.started(2);
    expect(s.surfaces()).toEqual({ plan: { step: 2 } });

    // Its message got a new id in the first rewind.
    s.rewind('patch "plan" { data /step = 2 }');
    await s.started(3);
    expect(s.surfaces()).toEqual({ plan: { step: 1 } });
    await s.turn('patch "plan" { data /step = 5 }');
    expect(s.surfaces()).toEqual({ plan: { step: 5 } });

    s.rewind(open);
    await s.started(4);
    expect(s.surfaces()).toEqual({});
    await s.stop();
  }, 30_000);

  it("takes the draft of a session that makes a template back with the conversation", async () => {
    const s = session(["--makes-template"]);
    const drafts = () =>
      s.posted.flatMap((m) => (m.type === "template-draft" ? [m.dsl.match(/"step":(\d)/)?.[1] ?? null] : []));
    await s.turn('surface "plan" wait=false { text "Plan" }');
    await s.turn('patch "plan" { data /step = 1 }');
    await s.turn('patch "plan" { data /step = 2 }');
    expect(drafts()).toEqual([null, "1", "2"]);

    s.rewind('patch "plan" { data /step = 2 }');
    await s.started(2);
    expect(drafts()).toEqual([null, "1", "2", "1"]);

    // Cut to before the draft was drawn, the next surface Claude opens is the draft, whatever its id.
    s.rewind('surface "plan" wait=false { text "Plan" }');
    await s.started(3);
    await s.turn('surface "weeks" wait=false { text "Weeks" }');
    expect(s.posted.filter((m) => m.type === "template-draft").at(-1)).toMatchObject({
      dsl: expect.stringContaining('surface "weeks"'),
    });
    expect(drafts()).toHaveLength(5);
    await s.stop();
  }, 30_000);

  it("goes on with the draft main names when a session that makes a template starts again", async () => {
    const s = session(["--makes-template"]);
    await s.turn('surface "plan" wait=false { text "Plan" }');
    await s.turn('surface "fields" wait=false { text "Fields" }');
    await s.stop();

    const resumed = session(["--makes-template", "--draft-surface=plan", "--resume", String(s.ids().at(-1))]);
    await resumed.started(2);
    await resumed.wait(() => expect(Object.keys(resumed.surfaces())).toEqual(["plan", "fields"]));
    const drafts = () => resumed.posted.flatMap((m) => (m.type === "template-draft" ? [m.surface] : []));
    // Without main's word the first surface Claude opens would be the draft.
    await resumed.turn('surface "more" wait=false { text "More" }');
    await resumed.turn('patch "fields" { data /n = 1 }');
    expect(drafts()).toEqual([]);
    await resumed.turn('patch "plan" { data /step = 1 }');
    expect(drafts()).toEqual(["plan"]);
    await resumed.stop();
  }, 30_000);

  it("goes on in the mode Claude Code is in, not the one the session started with", async () => {
    const s = session(["--permission-mode", "plan"]);
    for (const text of ["one", "approve", "three"]) await s.turn(text);
    s.rewind("three");
    await s.wait(() => expect(starts()).toHaveLength(2));
    expect(starts().map((x) => x.mode)).toEqual(["plan", "acceptEdits"]);
    await s.stop();
  }, 30_000);

  it("keeps a read-only session read-only, also when it is resumed later", async () => {
    const s = session(["--read-only"]);
    for (const text of ["one", "two"]) await s.turn(text);
    s.rewind("two");
    await s.wait(() => expect(starts()).toHaveLength(2));
    expect(starts()[1]?.mode).toBe("dontAsk");
    expect(existsSync(join(home, ".moonvane", "read-only", String(s.ids().at(-1))))).toBe(true);
    await s.stop();
  }, 30_000);

  it("leaves the chat as it is and says why while Claude works", async () => {
    const s = session();
    await s.turn("one");
    s.send({ type: "send", text: "hang" });
    await s.wait(() => expect(s.words()).toContain("hang"));
    s.rewind("one");
    await s.wait(() =>
      expect(s.words().at(-1)).toBe("Couldn't rewind: Claude is still working. Stop the turn, then rewind."),
    );
    expect(s.words().slice(0, 3)).toEqual(["one", "Answer to one", "hang"]);
    expect(starts()).toHaveLength(1);
    await s.stop();
  }, 30_000);

  it("starts again in the mode you picked when Claude Code left it by itself", async () => {
    const s = session(["--permission-mode", "auto"]);
    for (const text of ["one", "approve", "three"]) await s.turn(text);
    s.rewind("three");
    await s.wait(() => expect(starts()).toHaveLength(2));
    expect(starts().map((x) => x.mode)).toEqual(["auto", "auto"]);
    await s.stop();
  }, 30_000);

  it("does another rewind asked for while Claude Code starts, in the mode the session was in", async () => {
    const s = session(["--permission-mode", "plan"]);
    for (const text of ["one", "approve", "three", "four"]) await s.turn(text);
    writeFileSync(join(home, "slow"), "");
    s.rewind("four");
    await s.wait(() => expect(starts()).toHaveLength(2));
    s.rewind("three");
    await s.started(3);
    expect(starts().map((x) => x.mode)).toEqual(["plan", "acceptEdits", "acceptEdits"]);
    expect(s.words().slice(0, 4)).toEqual(["one", "Answer to one", "approve", "Answer to approve"]);
    await s.turn("instead");
    expect(s.words().at(-1)).toBe("Answer to instead");
    s.rewind("instead");
    await s.wait(() => expect(starts()).toHaveLength(4));
    // Picked just before another rewind: it counts there too.
    s.send({ type: "set-mode", mode: "plan" });
    s.rewind("approve");
    await s.started(5);
    expect(starts().at(-1)?.mode).toBe("plan");
    expect(s.shown.filter((m) => m.type === "error")).toEqual([]);
    // The Claude Code that was cut short while it started isn't the session's: nothing says it failed or stopped.
    expect(s.shown.filter((m) => m.type === "stopped" || JSON.stringify(m).includes('"auth":"failed"'))).toEqual([]);
    await s.stop();
  }, 30_000);

  it("still has the user's answers on surfaces from before it after a restart, and History lists them once", async () => {
    const s = session();
    await s.turn('surface "plan" wait=false { text "Plan" }');
    s.send({ type: "surface-reply", id: "plan", reply: 'reply "plan" { pick "a" }' });
    await s.wait(() => expect(s.words().at(-1)).toMatch(/^Answer to reply/));
    await s.turn("later");
    await s.turn("last");
    s.rewind("last");
    await s.started(2);
    s.rewind("later");
    await s.started(3);
    await s.stop();

    const restarted = session(["--resume", String(s.ids().at(-1))]);
    await restarted.turn('surface "plan-v2" replaces="plan" wait=false { text "Plan 2" }');
    const opened = restarted.shown.findLast((m) => m.chunk?.name === "moonvane.surface.open");
    expect(opened?.chunk?.value).toMatchObject({ id: "plan-v2", previousReply: { surfaceId: "plan", pick: ["a"] } });
    expect(summarizeSurfaceHistory().decisions.map((d) => d.id)).toEqual(["plan"]);
    await restarted.stop();
  }, 30_000);
});

describe("a coordinator's rewind", () => {
  it("tells main which of the user's messages are left, and no other session's does", async () => {
    const s = session(["--coordinator"]);
    await s.turn("#4211 goes first.");
    await s.sayTurn("08:58 #4220 ended a turn.", { who: "moonvane", label: "wake" });
    await s.turn("A new lockfile is fine.");
    const left = () => s.posted.flatMap((m) => (m.type === "rewound" ? [m.left] : []));
    s.rewind("A new lockfile is fine.");
    await s.started(2);
    expect(left()).toEqual([["#4211 goes first."]]);
    s.rewind("#4211 goes first.");
    await s.started(3);
    expect(left().at(-1)).toEqual([]);
    await s.stop();

    const other = session();
    for (const text of ["one", "two"]) await other.turn(text);
    other.rewind("two");
    await other.started(5);
    expect(other.posted.some((m) => m.type === "rewound")).toBe(false);
    await other.stop();
  }, 30_000);

  it("counts a message from before the part of a long conversation the chat holds as left", async () => {
    const id = randomUUID();
    const folder = join(home, ".claude", "projects", project.replace(/[^a-zA-Z0-9]/g, "-"));
    const texts = ["#4211 goes first.", ...Array.from({ length: 200 }, (_, i) => `Look again, ${i}.`), "And again."];
    let parentUuid: string | null = null;
    const lines = texts.flatMap((text) =>
      (["user", "assistant"] as const).map((type) => {
        const message = { role: type, content: type === "user" ? text : [{ type: "text", text: "Ok." }] };
        const uuid = randomUUID();
        const entry = { ...{ type, uuid, parentUuid, message, sessionId: id, cwd: project }, isSidechain: false };
        parentUuid = uuid;
        return JSON.stringify({ ...entry, timestamp: new Date().toISOString() });
      }),
    );
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, `${id}.jsonl`), `${lines.join("\n")}\n`);

    const s = session(["--coordinator", "--resume", id]);
    await s.wait(() => expect(s.words()).toContain("And again."));
    expect(s.words()).not.toContain("#4211 goes first.");
    await s.started(1);
    s.rewind("And again.");
    await s.wait(() => expect(s.posted.some((m) => m.type === "rewound")).toBe(true));
    const [left] = s.posted.flatMap((m) => (m.type === "rewound" ? [m.left] : []));
    expect(left).toContain("#4211 goes first.");
    expect(left).not.toContain("And again.");
    // One that starts after the stop would count as the next test's.
    await s.started(2);
    await s.stop();
  }, 30_000);

  it("goes to a message from before a compact, whose summary is then gone too", async () => {
    const t = new TranscriptFile(project);
    t.you("one");
    t.claude("Answer to one");
    t.you("two");
    t.claude("Looking at two");
    // In the turn of "two", so it stands before it in the chat.
    t.compact("What came before");
    t.claude("Answer to two");
    const s = session(["--resume", t.save(home)]);
    await s.wait(() => expect(s.words()).toContain("What came before"));
    await s.started(1);
    s.rewind("two");
    await s.wait(() => expect(starts()).toHaveLength(2));
    const rewoundTo = expect.stringMatching(/^Rewound to before “two”\./);
    expect(s.words()).toEqual(["one", "Answer to one", rewoundTo]);
    await s.turn("instead");
    await s.stop();

    const again = session(["--resume", String(s.ids().at(-1))]);
    await again.wait(() => expect(again.words()).toEqual(["one", "Answer to one", "instead", "Answer to instead"]));
    await again.started(3);
    await again.stop();
  }, 30_000);

  it("goes to a message after a compact, and keeps the summary and what came before it", async () => {
    const t = new TranscriptFile(project);
    t.you("one");
    t.claude("Answer to one");
    t.compact("What came before");
    t.you("two");
    t.claude("Answer to two");
    const s = session(["--resume", t.save(home)]);
    await s.started(1);
    s.rewind("two");
    await s.wait(() => expect(starts()).toHaveLength(2));
    const kept = ["one", "Answer to one", "What came before"];
    expect(s.words()).toEqual([...kept, expect.stringMatching(/^Rewound to before “two”\./)]);
    // The copy's messages have ids of their own by now, and are still found.
    s.rewind("one");
    await s.wait(() => expect(starts()).toHaveLength(3));
    expect(s.words()).toEqual([expect.stringMatching(/^Rewound to before “one”\./)]);
    await s.stop();
  }, 30_000);
});

describe("removing a turn", () => {
  const LINE = "Turn removed";
  const savedOf = (id: string | null | undefined) =>
    readFileSync(join(home, ".claude/projects", project.replace(/[^a-zA-Z0-9]/g, "-"), `${id}.jsonl`), "utf8");
  const three = async (argv: string[] = []) => {
    const s = session(argv);
    for (const text of ["one", "two", "three"]) await s.turn(text);
    return s;
  };

  it("takes it from the chat and from Claude, and keeps what came after, also after a restart", async () => {
    const s = await three();
    const [first] = s.ids();
    const original = savedOf(first);
    s.remove("two");
    // The second click of a double click.
    s.remove("two");
    await s.started(2);
    expect(s.words()).toEqual(["one", "Answer to one", LINE, "three", "Answer to three"]);
    const now = s.ids().at(-1);
    expect(now).not.toBe(first);
    expect(starts()[1]?.from).toBe(now);
    expect(savedOf(now)).not.toContain("two");
    expect(savedOf(first)).toBe(original);

    await s.turn("four");
    const words = ["one", "Answer to one", "three", "Answer to three", "four", "Answer to four"];
    expect(s.words()).toEqual(words);
    await s.stop();
    const again = session(["--resume", String(now)]);
    await again.wait(() => expect(again.words()).toEqual(words));
    // Its messages are found by the ids the copy gave them.
    await again.started(3);
    again.remove("three");
    await again.started(4);
    expect(again.words()).toEqual(["one", "Answer to one", LINE, "four", "Answer to four"]);
    await again.stop();
  }, 30_000);

  it("puts it back in the chat and for Claude, one after the other, until the conversation goes on", async () => {
    const s = await three();
    const [first] = s.ids();
    const all = s.words();
    s.remove("two");
    await s.started(2);
    s.remove("three");
    await s.started(3);
    expect(s.words()).toEqual(["one", "Answer to one", LINE]);
    s.putBack();
    await s.started(4);
    expect(s.words()).toEqual(["one", "Answer to one", LINE, "three", "Answer to three"]);
    s.putBack();
    await s.started(5);
    expect(s.words()).toEqual(all);
    expect(s.ids().at(-1)).toBe(first);
    expect(starts()[4]?.from).toBe(first);

    s.remove("one");
    await s.started(6);
    await s.turn("four");
    s.putBack();
    await s.wait(() => expect(s.words().at(-1)).toMatch(/^Couldn't put the turn back: The conversation has gone on/));
    expect(starts()).toHaveLength(6);
    await s.stop();
  }, 30_000);

  it("starts over when it was the only turn, and puts that back too", async () => {
    const s = session();
    await s.turn("one");
    s.remove("one");
    await s.started(2);
    expect(s.words()).toEqual([LINE]);
    expect(s.ids().at(-1)).toBeNull();
    expect(starts()[1]?.from).toBeUndefined();
    s.putBack();
    await s.started(3);
    expect(s.words()).toEqual(["one", "Answer to one"]);
    expect(starts()[2]?.from).toBe(s.ids()[0]);
    await s.stop();
  }, 30_000);

  it("puts a turn back into a copy that had no turn of its own yet", async () => {
    const first = await three();
    const id = String(first.ids().at(-1));
    await first.stop();
    const copy = session(["--fork", id]);
    await copy.started(2);
    copy.remove("two");
    await copy.started(3);
    copy.putBack();
    await copy.started(4);
    expect(copy.words()).toEqual(["one", "Answer to one", "two", "Answer to two", "three", "Answer to three"]);
    // Not the session it copied, which stays as it is.
    expect(copy.ids().at(-1)).not.toBe(id);
    copy.remove("two");
    await copy.started(5);
    expect(copy.words()).toEqual(["one", "Answer to one", LINE, "three", "Answer to three"]);
    await copy.stop();
  }, 30_000);

  it("says why it can't, and leaves the session as it runs", async () => {
    const t = new TranscriptFile(project);
    t.you("one");
    t.claude("Answer to one");
    t.compact("What came before");
    t.you("two");
    t.claude("Answer to two");
    const s = session(["--resume", t.save(home)]);
    await s.started(1);
    s.remove("one");
    await s.wait(() => expect(s.words().at(-1)).toMatch(/^Couldn't remove the turn: Claude goes on from a summary/));
    s.send({ type: "send", text: "hang" });
    await s.wait(() => expect(s.words()).toContain("hang"));
    s.remove("two");
    await s.wait(() => expect(s.words().at(-1)).toMatch(/^Couldn't remove the turn: Claude is still working/));
    expect(s.words().slice(0, 5)).toEqual(["one", "Answer to one", "What came before", "two", "Answer to two"]);
    expect(starts()).toHaveLength(1);
    await s.stop();
  }, 30_000);

  it("closes the surfaces the turn opened and keeps the others, also over a later rewind", async () => {
    const s = session();
    const late = 'surface "late" wait=false { text "Late" }';
    await s.turn('surface "plan" wait=false { text "Plan" }');
    await s.turn(late);
    await s.turn('patch "plan" { data /step = 1 }');
    await s.turn("last");
    s.remove(late);
    await s.started(2);
    expect(s.surfaces()).toEqual({ plan: { step: 1 } });
    s.putBack();
    await s.started(3);
    expect(s.surfaces()).toEqual({ plan: { step: 1 }, late: {} });
    s.remove(late);
    await s.started(4);
    s.rewind("last");
    await s.started(5);
    expect(s.surfaces()).toEqual({ plan: { step: 1 } });
    expect(s.words()).not.toContain(LINE);
    await s.stop();
  }, 30_000);

  it("has a surface that other turns opened too as they have it", async () => {
    const s = session();
    const plan = (says: string) => `surface "plan" wait=false { text "${says}" }`;
    const by = (says: string) => `patch "plan" { data /by = "${says}" }`;
    for (const text of [plan("First"), by("first"), plan("Second")]) await s.turn(text);
    s.remove(plan("Second"));
    await s.started(2);
    expect(s.surfaces()).toEqual({ plan: { by: "first" } });
    for (const text of [plan("Third"), by("third")]) await s.turn(text);
    s.remove(plan("First"));
    await s.started(3);
    expect(s.surfaces()).toEqual({ plan: { by: "third" } });
    await s.stop();
  }, 30_000);

  it("leaves no copy when you go on while it is made", async () => {
    const s = await three();
    // Claude Code is writing your message down as the copy is made.
    writeFileSync(join(home, "slow-write"), "");
    s.remove("two");
    s.send({ type: "send", text: "hang" });
    await s.wait(() => expect(s.words().at(-1)).toMatch(/^Couldn't remove the turn: Claude is still working/));
    const folder = join(home, ".claude/projects", project.replace(/[^a-zA-Z0-9]/g, "-"));
    expect(readdirSync(folder)).toHaveLength(1);
    await s.stop();
  }, 30_000);

  it("takes what Claude noted in it from the checklist, and brings that back with it", async () => {
    const s = session();
    const note = (choice: string) => `note_choice ${JSON.stringify({ choice, over: "x", why: "y" })}`;
    await s.turn(note("First"));
    await s.turn(note("Second"));
    await s.turn(note("Third"));
    s.remove(note("Second"));
    await s.started(2);
    const choices = () => s.checklist().flatMap((n) => n.choices);
    expect(choices()).toEqual(["First", "Third"]);
    expect(s.checklist().map((n) => n.after)).toEqual(["note_choice", "note_choice"]);
    s.putBack();
    await s.started(3);
    expect(choices()).toEqual(["First", "Second", "Third"]);
    await s.stop();
  }, 30_000);

  it("tells main of a coordinator's which messages are left, and when the turn was", async () => {
    const s = await three(["--coordinator"]);
    s.remove("two");
    await s.started(2);
    const [told] = s.posted.flatMap((m) => (m.type === "rewound" ? [m] : []));
    expect(told?.left).toEqual(["one", "three"]);
    expect(told?.removed?.said).toEqual(["two", "two"]);
    const [span] = told?.removed?.spans ?? [];
    expect(span?.from).toBeLessThanOrEqual(span?.to ?? 0);
    await s.stop();
  }, 30_000);
});

describe("what MoonVane said to a session", () => {
  const BRIEF = { who: "coordinator", label: "brief" };
  const ORDER = { who: "coordinator", label: "decided without you", word: "#4211 goes first" };
  const RULED = { ...ORDER, word: "Go on after a restart", rule: true };
  const WAKE = { who: "moonvane", label: "wake", wake: { at: 1, headline: "#4220 ended a turn", more: 2 } };

  it("is still the coordinator's once the session is opened again, copied or rewound, and in History", async () => {
    const first = session();
    await first.sayTurn("Fix the date filter.", BRIEF);
    await first.sayTurn("08:58 #4220 ended a turn.", WAKE);
    await first.sayTurn("Build on #4211's branch.", ORDER);
    await first.sayTurn("Go on where you were.", RULED);
    await first.turn("Use UTC");
    const saw = [
      ["Fix the date filter.", BRIEF],
      ["08:58 #4220 ended a turn.", WAKE],
      ["Build on #4211's branch.", ORDER],
      ["Go on where you were.", RULED],
      ["Use UTC", undefined],
    ];
    expect(first.said()).toEqual(saw);
    expect(statSync(join(home, ".moonvane", "said.jsonl")).mode & 0o777).toBe(0o600);
    const id = String(first.ids().at(-1));
    await first.stop();
    expect(await historyPreview(id)).toMatchObject({ first: "Fix the date filter." });
    expect((await listHistory()).map((s) => s.title)).toEqual(["Fix the date filter."]);

    const copy = session(["--fork", id]);
    await copy.wait(() => expect(copy.said()).toEqual(saw));
    await copy.stop();

    const again = session(["--resume", id]);
    await again.wait(() => expect(again.said()).toEqual(saw));
    await again.sayTurn("The end date counts too.", { who: "moonvane", label: "note" });
    again.rewind("Use UTC");
    await again.wait(() => expect(again.ids().at(-1)).not.toBe(id));
    const rewound = String(again.ids().at(-1));
    await again.stop();

    // The rewind's copy has ids of its own.
    const last = session(["--resume", rewound]);
    await last.wait(() => expect(last.said()).toEqual(saw.slice(0, 4)));
    await last.stop();
  }, 30_000);

  it("says so when who said it can't be kept, and Claude still gets it", async () => {
    writeFileSync(join(home, ".moonvane"), "");
    const s = session();
    await s.sayTurn("Fix the date filter.", BRIEF);
    expect(s.words()).toEqual([
      expect.stringMatching(/^After a restart, the next message will show as yours: /),
      "Fix the date filter.",
      expect.stringContaining("Fix the date filter."),
    ]);
    await s.stop();
  }, 30_000);
});

describe("a resumed session", () => {
  it("still shows what came after a compact when what came before can't be read, and says so", async () => {
    const t = new TranscriptFile(project);
    t.you("one");
    t.claude("Answer to one");
    t.compact("What came before");
    t.you("two");
    t.claude("Answer to two");
    // Kept twice, so which of the two it goes on with isn't known.
    const id = t.save(home);
    t.save(home, { folder: `${project}-copy` });
    const s = session(["--resume", id]);
    await s.wait(() =>
      expect(s.words().slice(0, 4)).toEqual([
        ...["What came before", "two", "Answer to two"],
        expect.stringMatching(/^The session's earlier messages can't be shown: Session .* has 2 transcripts/),
      ]),
    );
    await s.started(1);
    await s.stop();
  }, 30_000);

  it("keeps the stage after each turn, so a crash doesn't lose it", async () => {
    const s = session();
    await s.turn('surface "plan" wait=false { text "Plan" }');
    await s.turn('patch "plan" { data /step = 2 }');
    const id = String(s.ids().at(-1));
    // Read while the session still runs, as after a crash.
    expect(readStage(id).map((x) => [x.id, x.data])).toEqual([["plan", { step: 2 }]]);
    await s.stop();
  }, 30_000);

  it("shows the surfaces that were open when it ended, as they last were, and Claude can patch them", async () => {
    const s = session();
    await s.turn('surface "prs" title="Pull requests" wait=false { text "4" }');
    await s.turn('surface "prs-v2" replaces="prs" wait=false { text "5" }');
    await s.turn('patch "prs-v2" { data /count = 5 }');
    expect(s.surfaces()).toEqual({ prs: {}, "prs-v2": { count: 5 } });
    await s.stop();

    const id = String(s.ids().at(-1));
    const resumed = session(["--resume", id]);
    await resumed.started(2);
    await resumed.wait(() => expect(resumed.surfaces()).not.toEqual({}));
    expect(resumed.surfaces()).toEqual({ prs: {}, "prs-v2": { count: 5 } });
    await resumed.turn('patch "prs-v2" { data /count = 6 }');
    await resumed.stop();

    const again = session(["--resume", id]);
    await again.started(3);
    expect(again.surfaces()).toEqual({ prs: {}, "prs-v2": { count: 6 } });
    await again.stop();
  }, 30_000);

  it("keeps the stage of a Claude Code that ended by itself, and forgets a surface Claude closed since", async () => {
    const s = session();
    await s.turn('surface "plan" wait=false { text "Plan" }');
    s.send({ type: "send", text: "die" });
    await s.wait(() => expect(s.shown.some((m) => m.type === "stopped")).toBe(true));
    await s.stop();
    const id = String(s.ids().at(-1));
    expect(readStage(id).map((x) => x.id)).toEqual(["plan"]);

    const resumed = session(["--resume", id]);
    await resumed.started(2);
    await resumed.turn("close plan");
    expect(resumed.surfaces()).toEqual({});
    await resumed.stop();
    expect(readStage(id)).toEqual([]);
  }, 30_000);

  /** Writes a session whose subagents each ended in their own way, as Claude Code keeps them. */
  function withSubagents(): string {
    const id = "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a60";
    const folder = join(home, ".claude/projects", project.replace(/[^a-zA-Z0-9]/g, "-"));
    const inside = join(folder, id, "subagents");
    mkdirSync(inside, { recursive: true });
    type Entry = { type: string; at?: number; message?: object; attachment?: object; toolUseResult?: object };
    /** Each entry comes a second after the one before, or `at` a second of its own. */
    const linesOf = (start: number, entries: Entry[], extra: object) => {
      const uuids = entries.map(() => randomUUID());
      let second = start - 1;
      return entries.map(({ at, ...e }, i) => {
        second = at ?? second + 1;
        const timestamp = new Date(START + second * 1000).toISOString();
        const links = { uuid: uuids[i], parentUuid: uuids[i - 1] ?? null, sessionId: id, cwd: project };
        return JSON.stringify({ ...e, ...extra, ...links, timestamp });
      });
    };
    const you = (content: unknown): Entry => ({ type: "user", message: { role: "user", content } });
    const claude = (content: object[], model = "opus"): Entry => ({
      type: "assistant",
      message: { id: randomUUID(), role: "assistant", model, content },
    });
    const says = (text: string) => claude([{ type: "text", text }]);
    const calls = (call: string, name: string, input: object) => ({ type: "tool_use", id: call, name, input });
    const result = (call: string, content = "ok") => you([{ type: "tool_result", tool_use_id: call, content }]);
    const answers = (call: string, content: string, toolUseResult: object) => ({
      ...{ ...result(call, content), toolUseResult },
    });
    const asks = (call: string, description: string, more = {}) =>
      calls(call, "Agent", { description, subagent_type: "Explore", prompt: "Look", ...more });
    const told = (agent: string, status: string) =>
      `<task-notification>\n<task-id>${agent}</task-id>\n<status>${status}</status>\n<usage><subagent_tokens>900</subagent_tokens></usage>\n</task-notification>`;
    const compacted = { ...you("This session is being continued."), isCompactSummary: true };

    const main = linesOf(
      0,
      [
        you("Look around"),
        claude([asks("c1", "Find the totals", { name: "totals" }), asks("c2", "Run the tests"), asks("c3", "Read it")]),
        claude([asks("c5", "Watch the build"), asks("c6", "Look twice"), asks("c7", "Ask"), asks("c8", "Check it")]),
        answers("c5", "Launched", { status: "async_launched" }),
        answers("c6", "Launched", { status: "async_launched" }),
        answers("c8", "Launched", { status: "async_launched" }),
        { ...answers("c1", "The totals: 6", { status: "completed", totalTokens: 1200 }), at: 100 },
        { ...answers("c7", "First answer", { status: "completed" }), at: 101 },
        { type: "attachment", attachment: { type: "queued_command", prompt: told("a8", "failed") } },
        you(told("a5", "completed")),
        compacted,
        says("Done"),
      ],
      { isSidechain: false },
    );
    // A quit cut a line off, and Claude Code went on after it.
    main.splice(-1, 0, '{"type":"user","mess');
    writeFileSync(join(folder, `${id}.jsonl`), `${main.join("\n")}\n`);
    const agent = (agentId: string, start: number, meta: object | null, entries: Entry[]) => {
      const lines = linesOf(start, [you("Look"), ...entries], { isSidechain: true, agentId });
      writeFileSync(join(inside, `agent-${agentId}.jsonl`), `${lines.join("\n")}\n`);
      if (meta) writeFileSync(join(inside, `agent-${agentId}.meta.json`), JSON.stringify(meta));
    };
    agent("a1", 10, { toolUseId: "c1" }, [
      claude([calls("t1", "Grep", { pattern: "total" })]),
      result("t1"),
      compacted,
      claude([asks("c4", "Read the receipts")]),
      result("c4"),
      says("Found **6**."),
      claude([{ type: "text", text: "No response requested." }], "<synthetic>"),
    ]);
    agent("a2", 11, { toolUseId: "c2" }, [claude([{ type: "text", text: "API Error: overloaded" }], "<synthetic>")]);
    agent("a3", 12, { toolUseId: "c3" }, [claude([calls("t2", "Read", { file_path: "a.ts" })])]);
    agent("a4", 13, { toolUseId: "c4", parentAgentId: "a1" }, [
      { ...says("They add up."), message: { role: "assistant", content: "They add up.", stop_reason: "end_turn" } },
    ]);
    agent("a5", 14, { toolUseId: "c5" }, [says("It's green.")]);
    agent("a6", 15, { toolUseId: "c6" }, [says("Let me check the tests first.")]);
    agent("a7", 16, { toolUseId: "c7" }, [
      says("First answer"),
      { ...you("And the rest?"), at: 90_000 },
      says("Let me check that too."),
    ]);
    agent("a8", 17, { toolUseId: "c8" }, [claude([calls("t3", "Bash", { command: "npm test" })])]);
    // What Claude Code runs for itself has no call.
    agent("acompact-1", 18, null, [says("A summary")]);
    return id;
  }

  const START = Date.UTC(2026, 11, 27);

  it("has the subagents it ran before, with what each did, how it ended and who started it", async () => {
    const s = session(["--resume", withSubagents()]);
    await s.started(1);
    const agents = s.agents();
    expect([...agents.keys()]).toEqual(["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8"]);
    expect(agents.get("a1")).toMatchObject({
      ...{ toolUseId: "c1", parentId: null, name: "totals", description: "Find the totals", agentType: "Explore" },
      ...{ prompt: "Look", status: "completed", summary: "Found **6**.", result: "The totals: 6", toolUses: 2 },
      ...{ background: false, tokens: 1200, startedAt: START + 10_000, endedAt: START + 16_000 },
    });
    expect(agents.get("a1")?.steps[0]).toEqual({
      ...{ kind: "tool", id: "t1", name: "Grep", detail: "total", status: "done" },
    });
    expect(agents.get("a2")).toMatchObject({ status: "failed", summary: "API Error: overloaded" });
    expect(agents.get("a3")).toMatchObject({ status: "stopped", summary: null, steps: [{ status: "error" }] });
    expect(agents.get("a4")).toMatchObject({ parentId: "a1", description: "Read the receipts", status: "completed" });
    expect(agents.get("a5")).toMatchObject({ ...{ status: "completed", background: true }, summary: "It's green." });
    // Told while Claude worked.
    expect(agents.get("a8")).toMatchObject({ status: "failed", tokens: 900 });
    await s.stop();
  }, 30_000);

  it("keeps the subagents of the turns that stay when one is removed", async () => {
    const s = session(["--resume", withSubagents()]);
    await s.started(1);
    await s.turn("two");
    s.remove("two");
    await s.started(2);
    expect(s.agents().size).toBe(8);
    s.putBack();
    await s.started(3);
    s.remove("Look around");
    await s.started(4);
    expect(s.agents().size).toBe(0);
    await s.stop();
  }, 30_000);

  it("shows a subagent whose last words nothing calls its answer as stopped, and counts only the time it worked", async () => {
    const s = session(["--resume", withSubagents()]);
    await s.started(1);
    expect(s.agents().get("a6")).toMatchObject({ status: "stopped", summary: null });
    // It answered, and a day later Claude asked it for more, which a quit cut off.
    const twice = s.agents().get("a7");
    expect(twice).toMatchObject({ status: "stopped", result: null, summary: null });
    expect(Number(twice?.endedAt) - Number(twice?.startedAt)).toBe(2000);
    await s.stop();
  }, 30_000);
});

describe("before Claude Code runs", () => {
  it("says in the chat that nothing can be cut yet", async () => {
    mkdirSync(join(project, ".claude"), { recursive: true });
    writeFileSync(join(project, ".claude", "settings.json"), JSON.stringify({ model: "sonnet" }));
    const t = new TranscriptFile(project);
    t.you("one");
    const s = session(["--resume", t.save(home)]);
    await s.wait(() => expect(s.words()).toContain("one"));
    s.rewind("one");
    await s.wait(() => expect(s.words().at(-1)).toBe("Couldn't rewind: Claude Code has not started yet."));
    await s.stop();
  }, 30_000);
});

describe("the checklist", () => {
  const items = (...of: [string, string][]) =>
    `checklist ${JSON.stringify({ items: of.map(([text, status]) => ({ text, status })) })}`;
  const chose = (choice: string) => `note_choice ${JSON.stringify({ choice, over: "the other", why: "it fits" })}`;
  const PLANNED = items(["Read", "doing"], ["Fix", "waiting"]);
  const FIXING = items(["Read", "done"], ["Fix", "doing"]);
  /** As the two turns left it: nothing is under way once they are over. */
  const kept = [
    { after: "checklist", items: ["Read waiting", "Fix waiting"], choices: [] },
    { after: "note_choice", choices: ["Round once"] },
    { after: "checklist", items: ["Read done", "Fix waiting"], choices: [] },
  ];
  const three = async () => {
    const s = session();
    for (const text of [PLANNED, chose("Round once"), FIXING]) await s.turn(text);
    expect(s.checklist()).toEqual(kept);
    return s;
  };

  it("is the one from before when the session is resumed, also once Claude goes on from a summary", async () => {
    const s = await three();
    const id = String(s.ids().at(-1));
    await s.stop();
    expect(statSync(join(home, ".moonvane", "checklists", `${id}.json`)).mode & 0o777).toBe(0o600);

    const resumed = session(["--resume", id]);
    await resumed.started(2);
    expect(resumed.checklist()).toEqual(kept);
    await resumed.stop();

    const transcript = join(home, ".claude/projects", project.replace(/[^a-zA-Z0-9]/g, "-"), `${id}.jsonl`);
    const entry = { isSidechain: false, sessionId: id, cwd: project };
    const boundary = { ...entry, type: "system", subtype: "compact_boundary", uuid: randomUUID(), parentUuid: null };
    const message = { role: "user", content: "This session is being continued." };
    const links = { type: "user", uuid: randomUUID(), parentUuid: boundary.uuid, isCompactSummary: true };
    appendFileSync(transcript, `${JSON.stringify(boundary)}\n${JSON.stringify({ ...entry, ...links, message })}\n`);
    const compacted = session(["--resume", id]);
    await compacted.started(3);
    expect(compacted.words().at(-1)).toBe("This session is being continued.");
    expect(compacted.checklist()).toEqual(kept);
    // Nothing is left of the conversation before the first message, nor of what was said in it.
    compacted.rewind(PLANNED);
    await compacted.started(4);
    expect(compacted.checklist()).toEqual([]);
    await compacted.stop();
  }, 30_000);

  it("goes along into a copy, which then keeps its own", async () => {
    const s = await three();
    const id = String(s.ids().at(-1));
    await s.stop();
    const copy = session(["--fork", id]);
    await copy.started(2);
    expect(copy.checklist()).toEqual(kept);
    await copy.turn(chose("Drop the export"));
    const own = String(copy.ids().at(-1));
    expect(own).not.toBe(id);
    await copy.stop();

    for (const [i, [from, more]] of [[own, 1] as const, [id, 0] as const].entries()) {
      const again = session(["--resume", from]);
      await again.started(3 + i);
      expect(again.checklist()).toEqual(
        [...kept, { after: "note_choice", choices: ["Drop the export"] }].slice(0, 3 + more),
      );
      await again.stop();
    }
  }, 30_000);

  it("goes back with a rewind to what it was before the message, and stays so after a restart", async () => {
    const s = await three();
    s.rewind(FIXING);
    await s.started(2);
    expect(s.checklist()).toEqual(kept.slice(0, 2));
    // Its message got a new id in the first rewind.
    s.rewind(chose("Round once"));
    await s.started(3);
    expect(s.checklist()).toEqual(kept.slice(0, 1));
    const id = String(s.ids().at(-1));
    await s.stop();

    const resumed = session(["--resume", id]);
    await resumed.started(4);
    expect(resumed.checklist()).toEqual(kept.slice(0, 1));
    resumed.rewind(PLANNED);
    await resumed.started(5);
    expect(resumed.checklist()).toEqual([]);
    await resumed.stop();
  }, 30_000);

  it("says so when it can't be read or kept, and the session goes on", async () => {
    const s = await three();
    const id = String(s.ids().at(-1));
    await s.stop();
    writeFileSync(join(home, ".moonvane", "checklists", `${id}.json`), "[{}]");
    const resumed = session(["--resume", id]);
    await resumed.started(2);
    expect(resumed.words()).toContainEqual(expect.stringMatching(/^The session's checklist can't be shown: /));
    await clear([join(home, ".moonvane", "checklists")]);
    writeFileSync(join(home, ".moonvane", "checklists"), "");
    await resumed.turn(PLANNED);
    // The list and the turn's end both changed it, and it says so once.
    expect(resumed.words().filter((w) => w?.startsWith("A resumed session won't have this checklist: "))).toHaveLength(
      1,
    );
    expect(resumed.checklist().at(-1)?.items).toEqual(["Read waiting", "Fix waiting"]);
    await resumed.stop();
  }, 30_000);
});

describe("what main hears that a session spent", () => {
  const spent = (s: ReturnType<typeof session>) =>
    s.posted.flatMap((m) => (m.type === "spent" ? [{ usd: m.usd, tokens: m.tokens }] : []));
  const TURN = { usd: 1, tokens: 1000 };

  it.each(["--resume", "--fork"])(
    "is only what its turns cost since it started with %s",
    async (flag) => {
      const first = session();
      for (const text of ["one", "two"]) await first.turn(text);
      expect(spent(first)).toEqual([TURN, TURN]);
      await first.stop();

      const again = session([flag, first.ids().at(-1) ?? ""]);
      await again.started(2);
      await again.turn("three");
      await again.turn("four");
      expect(spent(again)).toEqual([TURN, TURN]);
      await again.stop();
    },
    30_000,
  );

  it("is only what a turn costs once a removed turn is put back", async () => {
    const s = session();
    for (const text of ["one", "two"]) await s.turn(text);
    s.remove("one");
    await s.started(2);
    s.putBack();
    await s.started(3);
    await s.turn("three");
    expect(spent(s)).toEqual([TURN, TURN, TURN]);
    await s.stop();
  }, 30_000);

  it("is a whole turn's cost when a rewind right after a restart leaves the old totals behind", async () => {
    const first = session();
    for (const text of ["one", "two", "three"]) await first.turn(text);
    await first.stop();
    const again = session(["--resume", first.ids().at(-1) ?? ""]);
    await again.started(2);
    again.rewind("two");
    await again.started(3);
    for (const text of ["four", "five", "six", "seven"]) await again.turn(text);
    expect(spent(again)).toEqual([TURN, TURN, TURN, TURN]);
    await again.stop();
  }, 30_000);
});
