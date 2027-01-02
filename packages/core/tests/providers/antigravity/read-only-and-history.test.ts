import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SDKSessionInfo } from "@anthropic-ai/claude-agent-sdk";
import { describe, expect, it, onTestFinished } from "vitest";
import {
  folderHistory,
  historyMessages,
  historyPreview,
  historyReader,
  historySession,
  isHistorySessionId,
  searchHistory,
} from "../../../src/conversation/history.js";
import {
  antigravityFolderHistory,
  antigravityHistorySession,
  listAntigravityHistory,
  recordAntigravitySession,
} from "../../../src/providers/antigravity/history.js";
import { runAntigravityReadOnly } from "../../../src/providers/antigravity/read-only.js";
import { wrongForm } from "../../../src/read-only/read-only.js";

function makeFakeReadOnlyAgy(): { cwd: string; script: string } {
  const cwd = mkdtempSync(join(tmpdir(), "moonvane-agy-ro-"));
  const script = join(cwd, "fake-agy-ro.mjs");
  writeFileSync(
    script,
    `
import { createInterface } from "node:readline";

let nextReq = 1;
const pending = new Map();
let currentMode = "auto";

const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\\n");
const notify = (method, params) => send({ jsonrpc: "2.0", method, params });
const callClient = (method, params) =>
  new Promise((resolve, reject) => {
    const id = "ro-" + nextReq++;
    pending.set(id, { resolve, reject });
    send({ jsonrpc: "2.0", id, method, params });
  });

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
  if (method === "initialize") {
    send({ jsonrpc: "2.0", id, result: { protocolVersion: 1 } });
    return;
  }
  if (method === "session/new") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        sessionId: "agy-ro-1",
        modes: { currentModeId: currentMode, availableModes: [{ id: "default" }, { id: "auto" }] },
      },
    });
    return;
  }
  if (method === "session/set_mode") {
    currentMode = params.modeId;
    send({ jsonrpc: "2.0", id, result: {} });
    return;
  }
  if (method === "session/prompt") {
    const text = params.prompt?.[0]?.text ?? "";
    if (text.includes("TRY_TOOLS")) {
      const readPerm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: { toolCallId: "tc-read", title: "view_file", kind: "read", rawInput: { AbsolutePath: "src/app.ts" } },
        options: [{ optionId: "once", name: "Allow", kind: "allow_once" }, { optionId: "deny", name: "Deny", kind: "reject_once" }],
      });
      if (readPerm.outcome?.optionId === "once") {
        notify("session/update", {
          sessionId: params.sessionId,
          update: {
            sessionUpdate: "tool_call",
            toolCallId: "tc-read",
            title: "view_file",
            kind: "read",
            status: "completed",
            rawInput: { AbsolutePath: "src/app.ts" },
          },
        });
      }
      const bashPerm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: { toolCallId: "tc-bash", title: "run_command", kind: "execute", rawInput: { CommandLine: "echo hi" } },
        options: [{ optionId: "once", name: "Allow", kind: "allow_once" }, { optionId: "deny", name: "Deny", kind: "reject_once" }],
      });
      const writePerm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: { toolCallId: "tc-write", title: "write_to_file", kind: "edit", rawInput: { TargetFile: "x.txt", CodeContent: "x" } },
        options: [{ optionId: "once", name: "Allow", kind: "allow_once" }, { optionId: "deny", name: "Deny", kind: "reject_once" }],
      });
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: {
            type: "text",
            text: "mode=" + currentMode + " read=" + readPerm.outcome?.optionId + " bash=" + bashPerm.outcome?.optionId + " write=" + writePerm.outcome?.optionId,
          },
        },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }
    if (text.includes("GOOD_JSON")) {
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "\`\`\`json\\n{\\"summary\\": \\"All good\\", \\"count\\": 2}\\n\`\`\`" },
        },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }
    if (text.includes("BAD_JSON")) {
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "not json at all" },
        },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }
    if (text.includes("HANG")) {
      // Wait for timeout abort to terminate the process cleanly.
      return;
    }
    send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
});
`,
    "utf8",
  );
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  return { cwd, script };
}

describe("runAntigravityReadOnly", () => {
  it("allows Read/Grep/Glob, tracks opened files, denies Bash/Write, and enforces noTools", async () => {
    const { cwd, script } = makeFakeReadOnlyAgy();
    const res = await runAntigravityReadOnly(
      { kind: "first-read", cwd, prompt: "TRY_TOOLS", timeoutMs: 10_000, what: "First read", provider: "antigravity" },
      { command: process.execPath, args: [script] },
    );
    expect(res.result).toBe("mode=default read=once bash=deny write=deny");
    expect(res.opened).toEqual([{ path: "src/app.ts", from: 1, to: 1, total: 1 }]);

    const noToolsRes = await runAntigravityReadOnly(
      {
        kind: "plan-draft",
        cwd,
        prompt: "TRY_TOOLS",
        noTools: true,
        timeoutMs: 10_000,
        what: "Plan draft",
        provider: "antigravity",
      },
      { command: process.execPath, args: [script] },
    );
    expect(noToolsRes.result).toBe("mode=default read=deny bash=deny write=deny");
    expect(noToolsRes.opened).toBeUndefined();
  });

  it("extracts JSON schema output and throws wrongForm on malformed JSON", async () => {
    const { cwd, script } = makeFakeReadOnlyAgy();
    const schema = { type: "object", required: ["summary", "count"] };

    const ok = await runAntigravityReadOnly(
      {
        kind: "handoff",
        cwd,
        prompt: "GOOD_JSON",
        schema,
        timeoutMs: 10_000,
        what: "Handoff",
        provider: "antigravity",
      },
      { command: process.execPath, args: [script] },
    );
    expect(ok.structuredOutput).toEqual({ summary: "All good", count: 2 });

    await expect(
      runAntigravityReadOnly(
        {
          kind: "handoff",
          cwd,
          prompt: "BAD_JSON",
          schema,
          timeoutMs: 10_000,
          what: "Handoff",
          provider: "antigravity",
        },
        { command: process.execPath, args: [script] },
      ),
    ).rejects.toThrow(wrongForm("Handoff"));
  });

  it("aborts cleanly when timeoutMs elapses", async () => {
    const { cwd, script } = makeFakeReadOnlyAgy();
    await expect(
      runAntigravityReadOnly(
        { kind: "stand-up", cwd, prompt: "HANG", timeoutMs: 150, what: "Stand-up", provider: "antigravity" },
        { command: process.execPath, args: [script] },
      ),
    ).rejects.toThrow(/Stand-up took longer than .* and was stopped/);
  });
});

describe("multi-provider History", () => {
  it("merges Claude and Antigravity sessions newest-first, supports lookup, preview, messages, and search", async () => {
    const histDir = mkdtempSync(join(tmpdir(), "moonvane-agy-hist-"));
    const claudeRoot = mkdtempSync(join(tmpdir(), "moonvane-claude-hist-"));
    onTestFinished(() => {
      rmSync(histDir, { recursive: true, force: true });
      rmSync(claudeRoot, { recursive: true, force: true });
    });

    const prevEnv = process.env.MOONVANE_ANTIGRAVITY_HISTORY_DIR;
    process.env.MOONVANE_ANTIGRAVITY_HISTORY_DIR = histDir;
    onTestFinished(() => {
      if (prevEnv === undefined) delete process.env.MOONVANE_ANTIGRAVITY_HISTORY_DIR;
      else process.env.MOONVANE_ANTIGRAVITY_HISTORY_DIR = prevEnv;
    });

    recordAntigravitySession(
      {
        sessionId: "agy-session-99",
        cwd: "/work/shop",
        gitBranch: "feat/acp",
        firstPrompt: "Investigate checkout latency",
        lastModified: 2000,
        messages: [
          { id: "u1", role: "user", parts: [{ type: "text", content: "Investigate checkout latency" }] },
          {
            id: "a1",
            role: "assistant",
            parts: [{ type: "text", content: "Found a slow SQL query in billing_invoices." }],
          },
        ],
      },
      histDir,
    );

    const claudeSession: SDKSessionInfo = {
      sessionId: "11111111-1111-4111-8111-111111111111",
      summary: "Claude work",
      firstPrompt: "Fix header spacing",
      cwd: "/work/shop",
      lastModified: 1000,
      gitBranch: "main",
    };

    const read = historyReader(
      claudeRoot,
      async () => [claudeSession],
      async () => undefined,
      () => listAntigravityHistory(histDir),
    );
    const merged = await read();
    expect(merged.map((s) => ({ id: s.sessionId, provider: s.provider }))).toEqual([
      { id: "agy-session-99", provider: "antigravity" },
      { id: claudeSession.sessionId, provider: undefined },
    ]);

    const perFolder = await folderHistory(
      "/work/shop",
      async () => [claudeSession],
      (dir) => antigravityFolderHistory(dir, histDir),
    );
    expect(perFolder).toHaveLength(2);

    const found = await historySession(
      "agy-session-99",
      async () => undefined,
      (id) => antigravityHistorySession(id, histDir),
    );
    expect(found).toMatchObject({
      sessionId: "agy-session-99",
      provider: "antigravity",
      title: "Investigate checkout latency",
      gitBranch: "feat/acp",
    });

    expect(isHistorySessionId("agy-session-99")).toBe(true);
    expect(isHistorySessionId("../../etc")).toBe(false);

    const msgs = await historyMessages("agy-session-99");
    expect(msgs).toHaveLength(2);

    const preview = await historyPreview("agy-session-99");
    expect(preview).toEqual({
      first: "Investigate checkout latency",
      recent: [{ role: "assistant", text: "Found a slow SQL query in billing_invoices." }],
    });

    const hits = await searchHistory("billing_invoices", ["agy-session-99", claudeSession.sessionId], {
      root: claudeRoot,
      antigravityDir: histDir,
    });
    expect(hits).toEqual([{ sessionId: "agy-session-99", snippet: "Found a slow SQL query in billing_invoices." }]);

    recordAntigravitySession(
      {
        sessionId: "agy-calls-1",
        cwd: "/work/billing",
        title: "Tool calls",
        messages: [
          { id: "u1", role: "user", parts: [{ type: "text", content: "Run tests" }] },
          {
            id: "a1",
            role: "assistant",
            parts: [
              {
                type: "tool-call",
                id: "call-1",
                name: "Bash",
                arguments: JSON.stringify({ command: "npm test" }),
                state: "input-complete",
              },
              { type: "tool-result", toolCallId: "call-1", content: "all 42 passed", state: "complete" },
              {
                type: "tool-call",
                id: "call-2",
                name: "Read",
                arguments: JSON.stringify({ file_path: "a.ts" }),
                state: "input-complete",
              },
            ],
          },
        ],
      },
      histDir,
    );
    const { lastCalls, callOutput } = await import("../../../src/conversation/history.js");
    expect(await lastCalls("agy-calls-1")).toEqual([
      { name: "Bash", input: { command: "npm test" }, open: false },
      { name: "Read", input: { file_path: "a.ts" }, open: true },
    ]);
    expect(await callOutput("agy-calls-1", "call-1")).toBe("all 42 passed");
    expect(await callOutput("agy-calls-1", "call-2")).toBeNull();
  });
});
