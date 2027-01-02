import { fork } from "node:child_process";
import { EventEmitter } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventType } from "@tanstack/ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ANTIGRAVITY_CAPABILITIES, type ApprovalCard, type HostMsg, NOTICE_FLAG } from "../../../src/protocol.js";
import { antigravityHistoryMessages, antigravityHistorySession } from "../../../src/providers/antigravity/history.js";
import type { ReadOnlyRequest } from "../../../src/read-only/read-only.js";
import type { SessionServerMsg } from "../../../src/session/hub.js";
import { runSession } from "../../../src/session/session-host.js";
import { isSurfaceChunk, SURFACE_EVENT } from "../../../src/surfaces/agui-events.js";

/** Minimal valid 1x1 transparent PNG encoded as base64. */
const TINY_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const tempDirs: string[] = [];
const prevAgy = process.env.MOONVANE_AGY;
const prevHist = process.env.MOONVANE_ANTIGRAVITY_HISTORY_DIR;

afterEach(() => {
  if (prevAgy === undefined) delete process.env.MOONVANE_AGY;
  else process.env.MOONVANE_AGY = prevAgy;
  if (prevHist === undefined) delete process.env.MOONVANE_ANTIGRAVITY_HISTORY_DIR;
  else process.env.MOONVANE_ANTIGRAVITY_HISTORY_DIR = prevHist;
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/**
 * Writes an executable fake `agy` binary that speaks ACP JSON-RPC 2.0 over stdio, invokes MoonVane's real
 * `LocalMcpBridge` over loopback HTTP, and records invocation argv + ACP method calls to a log file.
 */
function makeFakeAgyBinary(dir: string, logFile: string): string {
  const bin = join(dir, "fake-agy");
  writeFileSync(
    bin,
    `#!${process.execPath}
import { appendFileSync } from "node:fs";
import { createInterface } from "node:readline";

const LOG = ${JSON.stringify(logFile)};
const log = (entry) => appendFileSync(LOG, JSON.stringify(entry) + "\\n");
log({ event: "spawn", argv: process.argv.slice(2), cwd: process.cwd() });

let nextReq = 1;
const pending = new Map();
let savedMcp = [];
let currentMode = "default";
let activeSessionId = "agy-e2e-1";

const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\\n");
const notify = (method, params) => send({ jsonrpc: "2.0", method, params });
const callClient = (method, params) =>
  new Promise((resolve, reject) => {
    const id = "agy-" + nextReq++;
    pending.set(id, { resolve, reject });
    send({ jsonrpc: "2.0", id, method, params });
  });

const sessionPayload = (sessionId) => ({
  sessionId,
  modes: {
    currentModeId: currentMode,
    availableModes: [{ id: "default" }, { id: "plan" }, { id: "auto" }],
  },
  configOptions: [
    {
      id: "model",
      category: "model",
      currentValue: "gemini-3-pro",
      options: [
        { value: "gemini-3-pro", name: "Gemini 3 Pro", description: "Default" },
        { value: "gemini-3-flash", name: "Gemini 3 Flash", description: "Fast" },
      ],
    },
  ],
});

async function postMcp(server, rpcBody, includeAuth = true) {
  const headers = { "Content-Type": "application/json" };
  if (includeAuth) {
    for (const h of server.headers ?? []) headers[h.name] = h.value;
  }
  const res = await fetch(server.url, { method: "POST", headers, body: JSON.stringify(rpcBody) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const rl = createInterface({ input: process.stdin });
rl.on("line", async (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.id !== undefined && !msg.method) {
    const entry = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) entry?.reject(new Error(msg.error.message));
    else entry?.resolve(msg.result);
    return;
  }
  const { id, method, params } = msg;
  log({ event: "rpc", method, sessionId: params?.sessionId });

  if (method === "initialize") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: 1,
        agentInfo: { name: "agy", version: "0.99.0-e2e" },
        agentCapabilities: {
          loadSession: true,
          promptCapabilities: { image: true },
          mcpCapabilities: { http: true },
          sessionCapabilities: { resume: {}, fork: {} },
        },
      },
    });
    return;
  }
  if (method === "session/new") {
    savedMcp = params.mcpServers ?? [];
    activeSessionId = "agy-e2e-1";
    send({ jsonrpc: "2.0", id, result: sessionPayload(activeSessionId) });
    return;
  }
  if (method === "session/resume") {
    savedMcp = params.mcpServers ?? [];
    activeSessionId = params.sessionId;
    send({ jsonrpc: "2.0", id, result: sessionPayload(activeSessionId) });
    return;
  }
  if (method === "session/fork") {
    savedMcp = params.mcpServers ?? [];
    activeSessionId = params.sessionId + "-fork-2";
    send({ jsonrpc: "2.0", id, result: sessionPayload(activeSessionId) });
    return;
  }
  if (method === "session/set_mode") {
    currentMode = params.modeId;
    send({ jsonrpc: "2.0", id, result: {} });
    return;
  }
  if (method === "session/set_config_option") {
    send({ jsonrpc: "2.0", id, result: {} });
    return;
  }
  if (method === "session/prompt") {
    const blocks = Array.isArray(params.prompt) ? params.prompt : [];
    const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\\n");
    const images = blocks.filter((b) => b.type === "image");

    if (text.includes("THINK_AND_IMAGE")) {
      notify("session/update", {
        sessionId: params.sessionId,
        update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Inspecting the " } },
      });
      notify("session/update", {
        sessionId: params.sessionId,
        update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "attached PNG." } },
      });
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "Saw " + images.length + " image (" },
        },
      });
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: {
            type: "text",
            text: (images[0]?.mimeType ?? "none") + ", bytes=" + (images[0]?.data?.length ?? 0) + ").",
          },
        },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }

    if (text.includes("RUN_CMD:")) {
      const cmd = text.split("RUN_CMD:")[1].trim();
      const perm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: {
          toolCallId: "tc-" + nextReq,
          title: "run_command",
          kind: "execute",
          rawInput: { CommandLine: cmd },
        },
        options: [
          { optionId: "once", name: "Allow once", kind: "allow_once" },
          { optionId: "always", name: "Allow always", kind: "allow_always" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      });
      log({ event: "perm", cmd, optionId: perm.outcome?.optionId, mode: currentMode });
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "cmd=" + cmd + " perm=" + perm.outcome?.optionId + " mode=" + currentMode },
        },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }

    if (text.includes("OPEN_AND_PATCH_SURFACE")) {
      const ui = savedMcp.find((s) => s.name === "kladler_ui");
      const unauth = ui ? await postMcp(ui, { jsonrpc: "2.0", id: 1, method: "ping" }, false) : { status: 0 };
      const openPerm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: {
          toolCallId: "tc-open",
          title: "kladler_ui/surface_open",
          kind: "other",
          rawInput: { dsl: 'surface "deploy" title="Deploy status" wait=false { list id="steps" { row id="s1" title="Build" } }' },
        },
        options: [
          { optionId: "once", name: "Allow once", kind: "allow_once" },
          { optionId: "always", name: "Allow always", kind: "allow_always" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      });
      const patchPerm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: {
          toolCallId: "tc-patch",
          title: "kladler_ui/surface_patch",
          kind: "other",
          rawInput: { dsl: 'patch "deploy" { data /done = 1; append @steps { row id="s2" title="Verify" } }' },
        },
        options: [
          { optionId: "once", name: "Allow once", kind: "allow_once" },
          { optionId: "always", name: "Allow always", kind: "allow_always" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      });
      await postMcp(ui, { jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "2025-03-26" } });
      const opened = await postMcp(ui, {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "surface_open",
          arguments: {
            dsl: 'surface "deploy" title="Deploy status" wait=false { list id="steps" { row id="s1" title="Build" } }',
          },
        },
      });
      const patched = await postMcp(ui, {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/call",
        params: {
          name: "surface_patch",
          arguments: {
            dsl: 'patch "deploy" { data /done = 1; append @steps { row id="s2" title="Verify" } }',
          },
        },
      });
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: {
            type: "text",
            text: JSON.stringify({
              unauth: unauth.status,
              openPerm: openPerm.outcome?.optionId,
              patchPerm: patchPerm.outcome?.optionId,
              openText: opened.body?.result?.content?.[0]?.text,
              patchText: patched.body?.result?.content?.[0]?.text,
            }),
          },
        },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }

    if (text.includes("UPDATE_CHECKLIST")) {
      const cl = savedMcp.find((s) => s.name === "moonvane-checklist");
      const perm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: {
          toolCallId: "tc-checklist",
          title: "moonvane-checklist/checklist",
          kind: "other",
          rawInput: { items: [] },
        },
        options: [
          { optionId: "once", name: "Allow once", kind: "allow_once" },
          { optionId: "always", name: "Allow always", kind: "allow_always" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      });
      const res = await postMcp(cl, {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: {
          name: "checklist",
          arguments: {
            items: [
              { text: "Verify ACP handshake", status: "done" },
              { text: "Exercise LocalMcpBridge", status: "doing" },
              { text: "Check History resume", status: "waiting" },
            ],
          },
        },
      });
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: {
            type: "text",
            text: JSON.stringify({ perm: perm.outcome?.optionId, reply: res.body?.result?.content?.[0]?.text }),
          },
        },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }

    if (text.includes("READ_ONLY_QUERY")) {
      const readPerm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: {
          toolCallId: "tc-ro-read",
          title: "view_file",
          kind: "read",
          rawInput: { AbsolutePath: "src/index.ts" },
        },
        options: [
          { optionId: "once", name: "Allow once", kind: "allow_once" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      });
      if (readPerm.outcome?.optionId === "once") {
        notify("session/update", {
          sessionId: params.sessionId,
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "tc-ro-read",
            title: "view_file",
            kind: "read",
            status: "completed",
            rawInput: { AbsolutePath: "src/index.ts" },
          },
        });
      }
      const bashPerm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: {
          toolCallId: "tc-ro-bash",
          title: "run_command",
          kind: "execute",
          rawInput: { CommandLine: "git status" },
        },
        options: [
          { optionId: "once", name: "Allow once", kind: "allow_once" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      });
      const payload = text.includes("BAD_SCHEMA")
        ? "not valid json"
        : JSON.stringify({
            verdict: "ok",
            filesRead: ["src/index.ts"],
            readPerm: readPerm.outcome?.optionId,
            bashPerm: bashPerm.outcome?.optionId,
            mode: currentMode,
          });
      notify("session/update", {
        sessionId: params.sessionId,
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: payload } },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }

    notify("session/update", {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: "Echo(" + params.sessionId + "): " + text },
      },
    });
    send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
    return;
  }
  send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown method: " + method } });
});
`,
    { encoding: "utf8", mode: 0o755 },
  );
  return bin;
}

function readLog(logFile: string): Record<string, unknown>[] {
  if (!existsSync(logFile)) return [];
  return readFileSync(logFile, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Record<string, unknown>);
}

/** Starts a real `SessionHost` (`runSession`) wired to a fake `agy` executable via `MOONVANE_AGY`. */
function startAntigravityHost(
  opts: { argv?: string[]; cwd?: string; historyDir?: string; fakeAgy?: string; logFile?: string } = {},
) {
  const root = mkdtempSync(join(tmpdir(), "moonvane-agy-e2e-"));
  tempDirs.push(root);
  const project = opts.cwd ?? join(root, "project");
  mkdirSync(project, { recursive: true });
  const historyDir = opts.historyDir ?? join(root, "history");
  mkdirSync(historyDir, { recursive: true });
  const logFile = opts.logFile ?? join(root, "agy.log");
  const fakeAgy = opts.fakeAgy ?? makeFakeAgyBinary(root, logFile);

  process.env.MOONVANE_AGY = fakeAgy;
  process.env.MOONVANE_ANTIGRAVITY_HISTORY_DIR = historyDir;

  const main = new EventEmitter();
  const tab = new EventEmitter();
  const posted: HostMsg[] = [];
  const tabMsgs: SessionServerMsg[] = [];
  const stopped = new AbortController();
  const fromMain = (data: object) => main.emit("message", { data });

  const done = runSession({
    argv: ["--provider", "antigravity", ...(opts.argv ?? [])],
    cwd: project,
    pageOrigin: "app://kladler",
    liveKey: "",
    // Intentionally omit `signIn` so this verifies Antigravity never reads Claude's token file.
    host: {
      postMessage: (msg) => posted.push(msg),
      on: (e, fn) => main.on(e, fn),
    },
    stdout: () => undefined,
    stderr: () => undefined,
    installProcessHandlers: false,
    signal: stopped.signal,
    onExit: () => undefined,
  });

  main.emit("message", {
    data: { type: "tab" },
    ports: [
      {
        postMessage: (text: string) => tabMsgs.push(JSON.parse(text) as SessionServerMsg),
        on: (e: string, fn: (...a: never[]) => void) => tab.on(e, fn as never),
        start: () => undefined,
      },
    ],
  });

  const idleCount = () => posted.filter((m) => m.type === "idle").length;
  const cards = () => posted.flatMap((m) => (m.type === "card" ? [m.card] : []));
  const lastAssistantText = () => {
    const chunks = tabMsgs.flatMap((m) => (m.type === "agui" ? [m.chunk] : []));
    const start = chunks.findLastIndex((c) => c.type === EventType.TEXT_MESSAGE_START);
    if (start < 0) return "";
    return chunks
      .slice(start)
      .flatMap((c) => (c.type === EventType.TEXT_MESSAGE_CONTENT ? [c.delta] : []))
      .join("");
  };
  const notices = () =>
    tabMsgs.flatMap((m) =>
      m.type === "hello"
        ? m.messages
            .filter((msg) => msg.metadata?.[NOTICE_FLAG] === true)
            .map((msg) => msg.parts.map((p) => (p.type === "text" ? p.content : "")).join(""))
        : [],
    );

  return {
    root,
    project,
    historyDir,
    fakeAgy,
    logFile,
    posted,
    tabMsgs,
    fromMain,
    fromTab: (msg: object) => tab.emit("message", { data: JSON.stringify(msg) }),
    cards,
    notices,
    lastAssistantText,
    waitUp: () => vi.waitFor(() => expect(posted).toContainEqual({ type: "up", ok: true }), { timeout: 10_000 }),
    sendAndWait: async (text: string, images?: { mimeType: string; data: string }[]) => {
      const target = idleCount() + 1;
      tab.emit("message", { data: JSON.stringify({ type: "send", text, ...(images ? { images } : {}) }) });
      await vi.waitFor(() => expect(idleCount()).toBe(target), { timeout: 10_000 });
      return lastAssistantText();
    },
    stop: async () => {
      stopped.abort();
      await done;
    },
  };
}

// Executable script shebang (`#!/path/to/node`) is POSIX-only.
describe.skipIf(process.platform === "win32")("Antigravity E2E through real SessionHost and read-only-host", () => {
  it("advertises provider + capabilities on hello, loads ACP models, and streams thinking + text + pasted images", async () => {
    const s = startAntigravityHost();
    try {
      await s.waitUp();

      // Verify `hello` carries `provider: "antigravity"` and `ANTIGRAVITY_CAPABILITIES`.
      const hello = s.tabMsgs.find((m) => m.type === "hello");
      expect(hello).toMatchObject({
        type: "hello",
        provider: "antigravity",
        capabilities: ANTIGRAVITY_CAPABILITIES,
      });

      // Verify `SessionHub.attachAgent` receives ACP models even though it attaches before `start()` finishes.
      await vi.waitFor(
        () => {
          const settings = s.tabMsgs.findLast((m) => m.type === "session-settings");
          expect(settings?.type === "session-settings" && settings.settings.models.map((m) => m.value)).toEqual([
            "gemini-3-pro",
            "gemini-3-flash",
          ]);
        },
        { timeout: 10_000 },
      );

      // Verify fake `agy` binary was spawned with `["acp", "--process-per-session"]`.
      expect(readLog(s.logFile)).toContainEqual(
        expect.objectContaining({ event: "spawn", argv: ["acp", "--process-per-session"] }),
      );

      // Send a prompt with a pasted PNG image and verify thinking + text streaming end to end.
      const reply = await s.sendAndWait("THINK_AND_IMAGE", [{ mimeType: "image/png", data: TINY_PNG_BASE64 }]);
      expect(reply).toBe(`Saw 1 image (image/png, bytes=${TINY_PNG_BASE64.length}).`);

      const aguiChunks = s.tabMsgs.flatMap((m) => (m.type === "agui" ? [m.chunk] : []));
      const reasoningDeltas = aguiChunks
        .filter((c) => c.type === EventType.REASONING_MESSAGE_CONTENT)
        .map((c) => c.delta)
        .join("");
      expect(reasoningDeltas).toBe("Inspecting the attached PNG.");
      expect(aguiChunks.map((c) => c.type)).toEqual(
        expect.arrayContaining([
          EventType.RUN_STARTED,
          EventType.REASONING_START,
          EventType.REASONING_MESSAGE_START,
          EventType.REASONING_MESSAGE_CONTENT,
          EventType.REASONING_MESSAGE_END,
          EventType.REASONING_END,
          EventType.TEXT_MESSAGE_START,
          EventType.TEXT_MESSAGE_CONTENT,
          EventType.TEXT_MESSAGE_END,
          EventType.RUN_FINISHED,
        ]),
      );
    } finally {
      await s.stop();
    }
  }, 20_000);

  it("shows approval cards with Always, always sends allow_once to ACP, and persists Always in MoonVane", async () => {
    const s = startAntigravityHost();
    try {
      await s.waitUp();

      // First `npm test`: opens an approval card with a non-null `rule` (Always enabled).
      const firstTurn = s.sendAndWait("RUN_CMD: npm test");
      await vi.waitFor(() => expect(s.cards()).toHaveLength(1), { timeout: 10_000 });
      const firstCard = s.cards()[0] as ApprovalCard;
      expect(firstCard).toMatchObject({ kind: "approval", tool: "Bash", detail: "npm test" });
      expect(firstCard.rule).toBeTruthy();

      // User clicks Always: MoonVane records Always and replies `allow_once` ("once"), NEVER `allow_always`.
      s.fromMain({ type: "answer", id: firstCard.id, answer: { decision: "always" } });
      expect(await firstTurn).toContain("cmd=npm test perm=once");
      expect(s.posted.filter((m) => m.type === "always")).toHaveLength(1);

      // Second matching `npm test`: auto-allowed by MoonVane's CardBroker with NO card, still sending `once` to ACP.
      expect(await s.sendAndWait("RUN_CMD: npm test")).toContain("cmd=npm test perm=once");
      expect(s.cards()).toHaveLength(1);

      // Clearing Always makes the next call ask again, and denying sends `reject_once` ("deny").
      s.fromMain({ type: "always", kinds: [] });
      const thirdTurn = s.sendAndWait("RUN_CMD: npm test");
      await vi.waitFor(() => expect(s.cards()).toHaveLength(2), { timeout: 10_000 });
      s.fromMain({ type: "answer", id: s.cards()[1]?.id, answer: { decision: "deny" } });
      expect(await thirdTurn).toContain("cmd=npm test perm=deny");

      const perms = readLog(s.logFile).filter((e) => e.event === "perm");
      expect(perms.map((p) => p.optionId)).toEqual(["once", "once", "deny"]);
      expect(perms.every((p) => p.optionId !== "always")).toBe(true);
    } finally {
      await s.stop();
    }
  }, 20_000);

  it("enforces the send-guard on git push in a coordinator-started session even under --permission-mode auto", async () => {
    const s = startAntigravityHost({ argv: ["--started-by-coordinator", "--permission-mode", "auto"] });
    try {
      await s.waitUp();

      // First push: pinned to ask mode (`mode=default`), opens card, user denies.
      const denied = s.sendAndWait("RUN_CMD: git push origin main");
      await vi.waitFor(() => expect(s.cards()).toHaveLength(1), { timeout: 10_000 });
      expect(s.cards()[0]).toMatchObject({ kind: "approval", tool: "Bash", detail: "git push origin main" });
      s.fromMain({ type: "answer", id: s.cards()[0]?.id, answer: { decision: "deny" } });
      expect(await denied).toBe("cmd=git push origin main perm=deny mode=default");

      // Second push: user presses Always -> ACP receives `once` (never `always`), mode stays `default`.
      const allowed = s.sendAndWait("RUN_CMD: git push origin main");
      await vi.waitFor(() => expect(s.cards()).toHaveLength(2), { timeout: 10_000 });
      s.fromMain({ type: "answer", id: s.cards()[1]?.id, answer: { decision: "always" } });
      expect(await allowed).toBe("cmd=git push origin main perm=once mode=default");

      // Third push: covered by MoonVane's Always -> no new card, ACP still receives `once`.
      expect(await s.sendAndWait("RUN_CMD: git push origin main")).toBe(
        "cmd=git push origin main perm=once mode=default",
      );
      expect(s.cards()).toHaveLength(2);
    } finally {
      await s.stop();
    }
  }, 20_000);

  it("serves DSL surface_open, surface_patch, and checklist over the real LocalMcpBridge HTTP server", async () => {
    const s = startAntigravityHost();
    try {
      await s.waitUp();

      // Surface open + patch over loopback HTTP with bearer auth enforcement and zero approval cards.
      const surfaceRaw = await s.sendAndWait("OPEN_AND_PATCH_SURFACE");
      const surfaceRes = JSON.parse(surfaceRaw) as {
        unauth: number;
        openPerm: string;
        patchPerm: string;
        openText: string;
        patchText: string;
      };
      expect(surfaceRes.unauth).toBe(401);
      expect(surfaceRes.openPerm).toBe("once");
      expect(surfaceRes.patchPerm).toBe("once");
      expect(surfaceRes.openText).toContain('Surface "deploy" opened');
      expect(surfaceRes.patchText).toContain('Patched "deploy"');

      const surfaceEvents = s.tabMsgs.flatMap((m) => (m.type === "chunk" && isSurfaceChunk(m.chunk) ? [m.chunk] : []));
      expect(surfaceEvents.some((e) => e.name === SURFACE_EVENT.OPEN && e.value.id === "deploy")).toBe(true);
      const patchedEvent = surfaceEvents.find((e) => e.name === SURFACE_EVENT.PATCH && e.value.id === "deploy");
      expect(patchedEvent).toBeDefined();
      expect(patchedEvent?.name === SURFACE_EVENT.PATCH && patchedEvent.value.data).toEqual({ done: 1 });

      // Checklist tool over LocalMcpBridge broadcasts updated items without cards or error notices.
      const checklistRaw = await s.sendAndWait("UPDATE_CHECKLIST");
      expect(JSON.parse(checklistRaw)).toEqual({ perm: "once", reply: "Shown." });
      const checklistMsg = s.tabMsgs.findLast((m) => m.type === "checklist");
      expect(checklistMsg?.type === "checklist" && checklistMsg.checklist.at(-1)?.items).toEqual([
        { text: "Verify ACP handshake", status: "done" },
        { text: "Exercise LocalMcpBridge", status: "waiting" },
        { text: "Check History resume", status: "waiting" },
      ]);

      expect(s.cards()).toEqual([]);
      expect(s.notices()).toEqual([]);
    } finally {
      await s.stop();
    }
  }, 20_000);

  it("persists History under MOONVANE_ANTIGRAVITY_HISTORY_DIR and supports --resume and --fork cleanly", async () => {
    const first = startAntigravityHost();
    const { project, historyDir, fakeAgy, logFile } = first;
    try {
      await first.waitUp();
      expect(await first.sendAndWait("Initial architecture question")).toBe(
        "Echo(agy-e2e-1): Initial architecture question",
      );
    } finally {
      await first.stop();
    }

    // History record persisted for `agy-e2e-1`.
    expect(antigravityHistorySession("agy-e2e-1", historyDir)).toMatchObject({
      sessionId: "agy-e2e-1",
      cwd: project,
      provider: "antigravity",
      title: "Initial architecture question",
    });
    expect(antigravityHistoryMessages("agy-e2e-1", 300, historyDir)).toHaveLength(2);

    // Resume via `--resume agy-e2e-1 --provider antigravity`.
    const resumed = startAntigravityHost({
      argv: ["--resume", "agy-e2e-1"],
      cwd: project,
      historyDir,
      fakeAgy,
      logFile,
    });
    try {
      await resumed.waitUp();
      const resumedHello = resumed.tabMsgs.findLast((m) => m.type === "hello");
      expect(resumedHello?.type === "hello" && resumedHello.messages.length).toBe(2);
      expect(resumedHello?.type === "hello" && resumedHello.context).toMatchObject({
        cwd: project,
        sessionId: "agy-e2e-1",
        resumed: true,
      });
      expect(resumed.notices()).toEqual([]);
      expect(readLog(logFile)).toContainEqual({ event: "rpc", method: "session/resume", sessionId: "agy-e2e-1" });

      expect(await resumed.sendAndWait("Follow-up on resumed session")).toBe(
        "Echo(agy-e2e-1): Follow-up on resumed session",
      );
      expect(antigravityHistoryMessages("agy-e2e-1", 300, historyDir)).toHaveLength(4);
    } finally {
      await resumed.stop();
    }

    // Fork via `--fork agy-e2e-1 --provider antigravity` from a different launch cwd: resolves cwd from History.
    const otherCwd = mkdtempSync(join(tmpdir(), "moonvane-agy-other-cwd-"));
    tempDirs.push(otherCwd);
    const forked = startAntigravityHost({
      argv: ["--fork", "agy-e2e-1"],
      cwd: otherCwd,
      historyDir,
      fakeAgy,
      logFile,
    });
    try {
      await forked.waitUp();
      const forkedHello = forked.tabMsgs.findLast((m) => m.type === "hello");
      expect(forkedHello?.type === "hello" && forkedHello.context.cwd).toBe(project);
      expect(forkedHello?.type === "hello" && forkedHello.messages.length).toBe(4);
      expect(forked.notices()).toEqual([]);
      expect(readLog(logFile)).toContainEqual({ event: "rpc", method: "session/fork", sessionId: "agy-e2e-1" });

      expect(await forked.sendAndWait("Exploring alternate branch")).toBe(
        "Echo(agy-e2e-1-fork-2): Exploring alternate branch",
      );
      // Forked History record inherits the parent's 4 messages plus its own 2 messages.
      expect(antigravityHistoryMessages("agy-e2e-1-fork-2", 300, historyDir)).toHaveLength(6);
      expect(antigravityHistorySession("agy-e2e-1-fork-2", historyDir)).toMatchObject({
        sessionId: "agy-e2e-1-fork-2",
        cwd: project,
        provider: "antigravity",
      });
    } finally {
      await forked.stop();
    }
  }, 30_000);

  it("boots standalone session-host.ts child process with --provider antigravity without a Claude token", async () => {
    const root = mkdtempSync(join(tmpdir(), "moonvane-agy-proc-"));
    tempDirs.push(root);
    const emptyHome = join(root, "home");
    const project = join(root, "project");
    const historyDir = join(root, "history");
    mkdirSync(emptyHome, { recursive: true });
    mkdirSync(project, { recursive: true });
    mkdirSync(historyDir, { recursive: true });
    const fakeAgy = makeFakeAgyBinary(root, join(root, "agy.log"));

    const child = fork(
      join(import.meta.dirname, "..", "..", "..", "src", "session", "session-host.ts"),
      ["--provider", "antigravity"],
      {
        cwd: project,
        execArgv: [
          "--experimental-transform-types",
          "--no-warnings",
          "--conditions=@moonvane/source",
          "--import",
          join(import.meta.dirname, "..", "..", "fixtures", "utility-process.mjs"),
        ],
        env: {
          ...process.env,
          HOME: emptyHome,
          MOONVANE_PAGE_ORIGIN: "app://kladler",
          MOONVANE_AGY: fakeAgy,
          MOONVANE_ANTIGRAVITY_HISTORY_DIR: historyDir,
        },
        stdio: ["ignore", "pipe", "pipe", "ipc"],
      },
    );

    const msgs: HostMsg[] = [];
    child.on("message", (msg) => msgs.push(msg as HostMsg));
    const exited = new Promise<number | null>((resolve) => child.once("exit", (code) => resolve(code)));

    try {
      await vi.waitFor(() => expect(msgs).toContainEqual({ type: "ready" }), { timeout: 15_000 });
      await vi.waitFor(() => expect(msgs).toContainEqual({ type: "session", id: "agy-e2e-1" }), { timeout: 15_000 });
      await vi.waitFor(() => expect(msgs).toContainEqual({ type: "up", ok: true }), { timeout: 15_000 });
    } finally {
      child.kill("SIGTERM");
    }
    expect(await exited).toBe(0);
  }, 30_000);

  it("executes a provider: antigravity read-only query in a real read-only-host.ts child process", async () => {
    const root = mkdtempSync(join(tmpdir(), "moonvane-agy-ro-host-"));
    tempDirs.push(root);
    const emptyHome = join(root, "home");
    const project = join(root, "project");
    mkdirSync(emptyHome, { recursive: true });
    mkdirSync(project, { recursive: true });
    const fakeAgy = makeFakeAgyBinary(root, join(root, "agy.log"));

    const runReadOnlyChild = async (request: ReadOnlyRequest) => {
      const host = fork(join(import.meta.dirname, "..", "..", "..", "src", "read-only-host.ts"), [], {
        execArgv: [
          "--experimental-strip-types",
          "--no-warnings",
          "--conditions=@moonvane/source",
          "--import",
          join(import.meta.dirname, "..", "..", "fixtures", "utility-process.mjs"),
        ],
        env: { ...process.env, HOME: emptyHome, MOONVANE_AGY: fakeAgy },
        stdio: ["ignore", "inherit", "inherit", "ipc"],
      });
      const replied = new Promise<unknown>((resolve) => host.once("message", resolve));
      const exited = new Promise<number | null>((resolve) => host.once("exit", (code) => resolve(code)));
      host.send(request);
      const reply = await replied;
      expect(await exited).toBe(0);
      return reply;
    };

    const schema = { type: "object", required: ["verdict", "filesRead"] };
    const ok = await runReadOnlyChild({
      kind: "first-read",
      provider: "antigravity",
      cwd: project,
      prompt: "READ_ONLY_QUERY",
      schema,
      timeoutMs: 30_000,
      what: "Antigravity PR read",
    });
    expect(ok).toEqual({
      type: "done",
      result: expect.any(String),
      structuredOutput: {
        verdict: "ok",
        filesRead: ["src/index.ts"],
        readPerm: "once",
        bashPerm: "deny",
        mode: "default",
      },
      opened: [{ path: "src/index.ts", from: 1, to: 1, total: 1 }],
    });

    const bad = await runReadOnlyChild({
      kind: "first-read",
      provider: "antigravity",
      cwd: project,
      prompt: "READ_ONLY_QUERY BAD_SCHEMA",
      schema,
      timeoutMs: 30_000,
      what: "Antigravity PR read",
    });
    expect(bad).toMatchObject({
      type: "failed",
      error: expect.stringMatching(/Antigravity PR read/),
    });
  }, 30_000);

  it("does not apply Claude's sonnet coordinator model default to an Antigravity coordinator", async () => {
    const s = startAntigravityHost({ argv: ["--coordinator"] });
    try {
      await s.waitUp();
      const hello = s.tabMsgs.find((m) => m.type === "hello");
      expect(hello).toMatchObject({ type: "hello", provider: "antigravity" });
      await vi.waitFor(
        () => {
          const settings = s.tabMsgs.findLast((m) => m.type === "session-settings");
          expect(settings?.type).toBe("session-settings");
          if (settings?.type === "session-settings") {
            expect(settings.settings.model).not.toBe("sonnet");
            expect(settings.settings.effort).not.toBe("low");
          }
        },
        { timeout: 10_000 },
      );
    } finally {
      await s.stop();
    }
  }, 30_000);
});
