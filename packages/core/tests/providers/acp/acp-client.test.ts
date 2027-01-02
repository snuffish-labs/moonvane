import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StreamChunk, UIMessage } from "@tanstack/ai";
import { describe, expect, it, onTestFinished } from "vitest";
import { STOPPED_CODE } from "../../../src/agent/agui.js";
import { Transcript } from "../../../src/conversation/transcript.js";
import { AcpClient } from "../../../src/providers/acp/client.js";
import type {
  AcpPermissionRequest,
  AcpPermissionResponse,
  AcpSessionUpdate,
} from "../../../src/providers/acp/protocol.js";
import { AcpTurnTranslator, normalizeAcpTool } from "../../../src/providers/acp/translate.js";

/** Writes a real Node child-process ACP stdio server to a temp file and cleans it up on test finish. */
function makeFakeAcpServer(): { cwd: string; script: string } {
  const cwd = mkdtempSync(join(tmpdir(), "moonvane-acp-"));
  const script = join(cwd, "fake-acp.mjs");
  writeFileSync(
    script,
    `
import { createInterface } from "node:readline";

let nextReq = 1;
const pendingClientReqs = new Map();
let cancelled = false;

const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\\n");
const notify = (method, params) => send({ jsonrpc: "2.0", method, params });
const callClient = (method, params) =>
  new Promise((resolve, reject) => {
    const id = "srv-" + nextReq++;
    pendingClientReqs.set(id, { resolve, reject });
    send({ jsonrpc: "2.0", id, method, params });
  });

const rl = createInterface({ input: process.stdin });
rl.on("line", async (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.id !== undefined && !msg.method) {
    const entry = pendingClientReqs.get(msg.id);
    pendingClientReqs.delete(msg.id);
    if (msg.error) entry?.reject(new Error(msg.error.message));
    else entry?.resolve(msg.result);
    return;
  }
  const { id, method, params } = msg;
  if (method === "initialize") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: 1,
        agentInfo: { name: "fake-agy", version: "0.1.0" },
        agentCapabilities: { loadSession: true, mcpCapabilities: { http: true } },
      },
    });
    return;
  }
  if (method === "session/new") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        sessionId: "acp-sess-1",
        modes: { currentModeId: "default", availableModes: [{ id: "default", name: "Ask" }, { id: "plan", name: "Plan" }] },
        configOptions: [{ id: "model", currentValue: "gemini-3-pro", options: [{ value: "gemini-3-pro", name: "Gemini 3 Pro" }] }],
      },
    });
    return;
  }
  if (method === "session/cancel") {
    cancelled = true;
    return;
  }
  if (method === "session/prompt") {
    cancelled = false;
    const text = params.prompt?.[0]?.text ?? "";
    if (text === "CRASH") {
      process.stderr.write("fatal upstream error\\n");
      process.exit(2);
    }
    if (text === "CANCEL_ME") {
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "tool_call",
          toolCallId: "tc-hang",
          title: "run_command",
          kind: "execute",
          status: "in_progress",
          rawInput: { CommandLine: "sleep 60" },
        },
      });
      await new Promise((r) => setTimeout(r, 120));
      send({ jsonrpc: "2.0", id, result: { stopReason: cancelled ? "cancelled" : "end_turn" } });
      return;
    }
    // Stream thought, ask permission for a bash call, run it, then stream text answer.
    notify("session/update", {
      sessionId: params.sessionId,
      update: { sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "Let me check git status." } },
    });
    const perm = await callClient("session/request_permission", {
      sessionId: params.sessionId,
      toolCall: {
        toolCallId: "tc-1",
        title: "run_command",
        kind: "execute",
        rawInput: { CommandLine: "git status", Description: "Check status" },
      },
      options: [
        { optionId: "allow", name: "Allow once", kind: "allow_once" },
        { optionId: "deny", name: "Deny", kind: "reject_once" },
      ],
    });
    notify("session/update", {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: "tool_call",
        toolCallId: "tc-1",
        title: "run_command",
        kind: "execute",
        status: "in_progress",
        rawInput: { CommandLine: "git status", Description: "Check status" },
      },
    });
    notify("session/update", {
      sessionId: params.sessionId,
      update: {
        sessionUpdate: "tool_call_update",
        toolCallId: "tc-1",
        status: "completed",
        rawOutput: perm.outcome?.optionId === "allow" ? "On branch main" : "denied",
      },
    });
    notify("session/update", {
      sessionId: params.sessionId,
      update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Hello " } },
    });
    notify("session/update", {
      sessionId: params.sessionId,
      update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "from ACP!" } },
    });
    notify("session/update", {
      sessionId: params.sessionId,
      update: { sessionUpdate: "usage_update", used: 4000, size: 100000, cost: { amount: 0.02 } },
    });
    send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
    return;
  }
  send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown method: " + method } });
});
`,
    "utf8",
  );
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  return { cwd, script };
}

describe("normalizeAcpTool", () => {
  it("maps Antigravity and ACP built-in tools to canonical MoonVane tool names and input keys", () => {
    expect(
      normalizeAcpTool("run_command", "execute", { CommandLine: "npm test", Description: "Run tests" }),
    ).toMatchObject({
      name: "Bash",
      input: { command: "npm test", description: "Run tests" },
    });
    expect(
      normalizeAcpTool("replace_file_content", "edit", {
        TargetFile: "src/a.ts",
        TargetContent: "old",
        ReplacementContent: "new",
      }),
    ).toMatchObject({
      name: "Edit",
      input: { file_path: "src/a.ts", old_string: "old", new_string: "new" },
    });
    expect(normalizeAcpTool("write_to_file", "edit", { TargetFile: "src/b.ts", CodeContent: "hi" })).toMatchObject({
      name: "Write",
      input: { file_path: "src/b.ts", content: "hi" },
    });
    expect(normalizeAcpTool("view_file", "read", { AbsolutePath: "/repo/a.ts" })).toMatchObject({
      name: "Read",
      input: { file_path: "/repo/a.ts" },
    });
    expect(normalizeAcpTool("search_directory", "search", { Query: "foo", SearchPath: "src" })).toMatchObject({
      name: "Grep",
      input: { pattern: "foo", path: "src" },
    });
    expect(normalizeAcpTool("find_file", "search", { Pattern: "*.ts" })).toMatchObject({
      name: "Glob",
      input: { pattern: "*.ts" },
    });
    expect(normalizeAcpTool("kladler_ui/surface_open", "other", { dsl: "surface ..." })).toEqual({
      name: "mcp__kladler_ui__surface_open",
      input: { dsl: "surface ..." },
    });
  });
});

describe("AcpClient + AcpTurnTranslator over real stdio subprocess", () => {
  it("completes handshake, streams thought/tool/text chunks into Transcript, handles permission callbacks, and cancels cleanly", async () => {
    const { cwd, script } = makeFakeAcpServer();
    const transcript = new Transcript();
    const chunks: StreamChunk[] = [];
    const usages: unknown[] = [];
    const translator = new AcpTurnTranslator({
      threadId: "thread-1",
      onChunk: (chunk) => {
        chunks.push(chunk);
        transcript.addChunk(chunk);
      },
      onUsage: (u) => usages.push(u),
    });

    const permissionRequests: AcpPermissionRequest[] = [];
    const client = new AcpClient({
      command: process.execPath,
      args: [script],
      cwd,
      onNotification: (method, params) => {
        if (method === "session/update" && params.update) {
          translator.onUpdate(params.update as AcpSessionUpdate);
        }
      },
      onRequest: async (method, params): Promise<AcpPermissionResponse> => {
        if (method === "session/request_permission") {
          permissionRequests.push(params as AcpPermissionRequest);
          return { outcome: { outcome: "selected", optionId: "allow" } };
        }
        throw new Error(`Unexpected request: ${method}`);
      },
    });
    onTestFinished(() => client.close());

    const init = await client.initialize({ protocolVersion: 1, clientInfo: { name: "moonvane", version: "0.1.0" } });
    expect(init.agentInfo?.name).toBe("fake-agy");

    const sess = await client.newSession({ cwd, mcpServers: [] });
    expect(sess.sessionId).toBe("acp-sess-1");

    // Turn 1: thought + permission-gated Bash call + streamed text + usage.
    transcript.addUser("Check git status");
    translator.start("run-1", "gemini-3-pro");
    const res1 = await client.prompt({
      sessionId: sess.sessionId,
      prompt: [{ type: "text", text: "Check git status" }],
    });
    translator.finish(res1.stopReason);

    expect(permissionRequests).toHaveLength(1);
    expect(usages).toEqual([
      {
        fields: {
          context: {
            tokens: 4000,
            max: 100000,
            percent: 4,
            autoCompact: null,
            parts: { error: "Context breakdown is not reported by this provider." },
          },
          costUsd: 0.02,
        },
      },
    ]);
    const assistant = (transcript.snapshot() as UIMessage[]).find((m) => m.role === "assistant");
    expect(assistant?.parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "thinking", content: "Let me check git status." }),
        expect.objectContaining({ type: "tool-call", id: "tc-1", name: "Bash" }),
        expect.objectContaining({ type: "tool-result", toolCallId: "tc-1", content: "On branch main" }),
        expect.objectContaining({ type: "text", content: "Hello from ACP!" }),
      ]),
    );

    // Turn 2: cancel mid-tool synthesizes interrupted result and emits STOPPED_CODE RUN_ERROR.
    chunks.length = 0;
    transcript.addUser("CANCEL_ME");
    translator.start("run-2", "gemini-3-pro");
    const promptPromise = client.prompt({
      sessionId: sess.sessionId,
      prompt: [{ type: "text", text: "CANCEL_ME" }],
    });
    client.cancel(sess.sessionId);
    const res2 = await promptPromise;
    translator.finish(res2.stopReason);

    expect(chunks).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "TOOL_CALL_RESULT",
          toolCallId: "tc-hang",
          content: JSON.stringify({ status: "interrupted" }),
        }),
        expect.objectContaining({ type: "RUN_ERROR", code: STOPPED_CODE }),
      ]),
    );
  });

  it("rejects in-flight prompt and reports stderr tail when the ACP subprocess crashes", async () => {
    const { cwd, script } = makeFakeAcpServer();
    let exitErr: Error | undefined;
    const client = new AcpClient({
      command: process.execPath,
      args: [script],
      cwd,
      onExit: (err) => {
        exitErr = err;
      },
    });
    onTestFinished(() => client.close());

    await client.initialize({ protocolVersion: 1, clientInfo: { name: "moonvane", version: "0.1.0" } });
    const sess = await client.newSession({ cwd, mcpServers: [] });
    await expect(
      client.prompt({ sessionId: sess.sessionId, prompt: [{ type: "text", text: "CRASH" }] }),
    ).rejects.toThrow(/fatal upstream error/);
    expect(exitErr?.message).toMatch(/exit code 2.*fatal upstream error/);
  });
});
