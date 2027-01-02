import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StreamChunk } from "@tanstack/ai";
import { describe, expect, it, onTestFinished } from "vitest";
import type { UsageUpdate } from "../../../src/agent/agent.js";
import { CardBroker } from "../../../src/cards/cards.js";
import type { ApprovalCard, Card, SlashCommandInfo } from "../../../src/protocol.js";
import { AcpTurnTranslator, normalizeAcpTool } from "../../../src/providers/acp/translate.js";
import {
  antigravityFingerprintsBeforeKit,
  antigravityFolderSettings,
  antigravityTrustFingerprint,
} from "../../../src/providers/antigravity/folder-settings.js";
import {
  antigravityHistoryMessages,
  antigravityHistoryPreview,
  antigravityHistorySession,
  listAntigravityHistory,
  recordAntigravitySession,
  searchAntigravityHistory,
} from "../../../src/providers/antigravity/history.js";
import { handleAcpPermission } from "../../../src/providers/antigravity/permissions.js";
import { createAntigravityProvider } from "../../../src/providers/antigravity/provider.js";
import { runAntigravityReadOnly } from "../../../src/providers/antigravity/read-only.js";
import { MOONVANE_AUTO_ALLOWED_TOOLS } from "../../../src/session/hub.js";

describe("normalizeAcpTool", () => {
  it("normalizes built-in tools, locations fallback, MCP names, and kind fallbacks", () => {
    expect(
      normalizeAcpTool("run_command", "execute", { CommandLine: "git status", Description: "Check status" }),
    ).toEqual({
      name: "Bash",
      input: {
        CommandLine: "git status",
        Description: "Check status",
        command: "git status",
        description: "Check status",
      },
    });
    expect(normalizeAcpTool("git diff", "execute", {})).toEqual({ name: "Bash", input: { command: "git diff" } });
    expect(
      normalizeAcpTool("replace_file_content", "edit", { TargetContent: "a", ReplacementContent: "b" }, [
        { path: "src/x.ts" },
      ]),
    ).toMatchObject({ name: "Edit", input: { file_path: "src/x.ts", old_string: "a", new_string: "b" } });
    expect(normalizeAcpTool("write_to_file", "edit", { TargetFile: "a.ts", CodeContent: "hello" })).toMatchObject({
      name: "Write",
      input: { file_path: "a.ts", content: "hello" },
    });
    expect(normalizeAcpTool("view_file", "read", null, [{ path: "README.md" }])).toEqual({
      name: "Read",
      input: { file_path: "README.md" },
    });
    expect(normalizeAcpTool("grep_search", "search", { Query: "foo", SearchPath: "src" })).toMatchObject({
      name: "Grep",
      input: { pattern: "foo", path: "src" },
    });
    expect(normalizeAcpTool("find_by_name", "search", { Pattern: "*.ts", SearchDirectory: "packages" })).toMatchObject({
      name: "Glob",
      input: { pattern: "*.ts", path: "packages" },
    });
    expect(normalizeAcpTool("mcp__ui__open", "other", { a: 1 })).toEqual({ name: "mcp__ui__open", input: { a: 1 } });
    expect(normalizeAcpTool("srv:do_thing", "other", {})).toEqual({ name: "mcp__srv__do_thing", input: {} });
    expect(normalizeAcpTool("custom_read", "read", {})).toEqual({ name: "Read", input: {} });
    expect(normalizeAcpTool("custom_edit", "edit", {})).toEqual({ name: "Edit", input: {} });
    expect(normalizeAcpTool("custom_search", "search", {})).toEqual({ name: "Grep", input: {} });
    expect(normalizeAcpTool(undefined, undefined, "not-an-object")).toEqual({ name: "Tool", input: {} });

    // Antigravity ACP wraps MCP tool calls as `call_mcp_tool` with `kind: "execute"` and `title: "MCP Tool <name>"`.
    expect(
      normalizeAcpTool(
        "MCP Tool surface_open",
        "execute",
        { ServerName: "kladler_ui", ToolName: "surface_open", Arguments: { dsl: 'surface "x" {}' } },
        undefined,
        "call_mcp_tool",
      ),
    ).toEqual({
      name: "mcp__kladler_ui__surface_open",
      input: { dsl: 'surface "x" {}' },
    });

    // Antigravity `ask_question` sends `title: "Run ask_question"`, `name: "ask_question"`, and string options.
    expect(
      normalizeAcpTool(
        "Run ask_question",
        "other",
        {
          questions: [
            {
              question: "Which issues?",
              is_multi_select: false,
              options: ["(Recommended) Free only", "All open"],
            },
          ],
        },
        undefined,
        "ask_question",
      ),
    ).toMatchObject({
      name: "AskUserQuestion",
      input: {
        questions: [
          {
            question: "Which issues?",
            header: "Question",
            multiSelect: false,
            options: [
              { label: "(Recommended) Free only", description: "" },
              { label: "All open", description: "" },
            ],
          },
        ],
      },
    });
  });
});

describe("AcpTurnTranslator edge cases", () => {
  it("translates all sessionUpdate shapes, usage, commands, tool content types, and failure/max_tokens endings", () => {
    const chunks: StreamChunk[] = [];
    const modes: string[] = [];
    const commands: SlashCommandInfo[][] = [];
    const usages: UsageUpdate[] = [];
    const t = new AcpTurnTranslator({
      threadId: "th-1",
      onChunk: (c) => chunks.push(c),
      onMode: (m) => modes.push(m),
      onCommands: (c) => commands.push(c),
      onUsage: (u) => usages.push(u),
      now: () => 1000,
      genId: () => "id-1",
    });

    // Ignored updates while no turn is active.
    t.onUpdate({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "ignored" } });
    t.finish("end_turn");
    t.fail("ignored");

    t.start("run-1", "gemini-3-pro");
    expect(t.active).toBe(true);
    t.onUpdate({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "thinking" } });
    t.onUpdate({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "answer" } });
    // Switching back from text to reasoning closes text cleanly.
    t.onUpdate({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: "more" } });

    // Tool call that finishes immediately with diff content, plus update-only tool calls with object/array/string outputs.
    t.onUpdate({
      sessionUpdate: "tool_call",
      toolCallId: "tc-1",
      title: "replace_file_content",
      kind: "edit",
      status: "completed",
      rawInput: { TargetFile: "a.ts" },
      content: [
        { type: "diff", path: "a.ts" },
        { type: "text", text: "ok" },
        { type: "content", content: { type: "text", text: "inner" } },
      ],
    });
    t.onUpdate({
      sessionUpdate: "tool_call_update",
      toolCallId: "tc-2",
      title: "run_command",
      kind: "execute",
      status: "completed",
      rawInput: { CommandLine: "ls" },
      rawOutput: { content: [{ text: "line1" }, { text: "line2" }] },
    });
    t.onUpdate({
      sessionUpdate: "tool_call_update",
      toolCallId: "tc-3",
      title: "view_file",
      kind: "read",
      status: "failed",
      rawOutput: { text: "not found" },
    });
    t.onUpdate({
      sessionUpdate: "tool_call_update",
      toolCallId: "tc-4",
      title: "view_file",
      kind: "read",
      status: "completed",
      rawOutput: { ok: true },
    });
    // Unresolved tool call gets synthesized on finish.
    t.onUpdate({
      sessionUpdate: "tool_call",
      toolCallId: "tc-open",
      title: "grep_search",
      kind: "search",
      status: "in_progress",
    });

    t.onUpdate({ sessionUpdate: "current_mode_update", currentModeId: "plan" });
    t.onUpdate({
      sessionUpdate: "available_commands_update",
      availableCommands: [{ name: "help", description: "Show help", input: { hint: "[topic]" } }, { name: "" }],
    });
    t.onUpdate({ sessionUpdate: "usage_update", used: 1200, size: 100_000, cost: { amount: 0.05, currency: "USD" } });
    t.finish("max_tokens");
    expect(t.active).toBe(false);

    expect(modes).toEqual(["plan"]);
    expect(commands).toEqual([[{ name: "help", description: "Show help", argumentHint: "[topic]" }]]);
    expect(usages).toHaveLength(1);
    expect(chunks.some((c) => c.type === "RUN_FINISHED" && c.finishReason === "length")).toBe(true);
    expect(chunks.some((c) => c.type === "TOOL_CALL_RESULT" && c.toolCallId === "tc-open")).toBe(true);

    // Explicit failure path.
    t.start("run-2", "gemini-3-pro");
    t.fail("boom", "custom_code");
    expect(chunks.some((c) => c.type === "RUN_ERROR" && c.message === "boom" && c.code === "custom_code")).toBe(true);
  });
});

describe("Antigravity provider, permissions, folder-settings, read-only, and history edge cases", () => {
  it("handles permission allowedTools, empty option cancellation, folder unreadable configs, and history misses", async () => {
    const dir = mkdtempSync(join(tmpdir(), "moonvane-agy-edge-"));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));

    // Permissions: allowedTools denial and cancelled when no matching option exists.
    const cards = new CardBroker(
      { onCard: () => undefined, onClosed: () => undefined, onAlways: () => undefined },
      MOONVANE_AUTO_ALLOWED_TOOLS,
      dir,
      () => [],
    );
    const ac = new AbortController();
    const denied = await handleAcpPermission(
      {
        sessionId: "s1",
        toolCall: { toolCallId: "t1", title: "run_command", kind: "execute", rawInput: { CommandLine: "ls" } },
        options: [{ optionId: "deny", name: "Deny", kind: "reject_once" }],
      },
      { cards, localGroups: [], asksToSend: false, scheduled: false, readOnly: false, allowedTools: new Set(["Read"]) },
      ac.signal,
    );
    expect(denied).toEqual({ outcome: { outcome: "selected", optionId: "deny" } });

    const cancelled = await handleAcpPermission(
      {
        sessionId: "s1",
        toolCall: { toolCallId: "t2", title: "view_file", kind: "read", rawInput: { AbsolutePath: "a.ts" } },
        options: [],
      },
      { cards, localGroups: [], asksToSend: false, scheduled: false, readOnly: true },
      ac.signal,
    );
    expect(cancelled).toEqual({ outcome: { outcome: "cancelled" } });

    // Folder settings: unreadable JSON + URL MCP server + kit directory.
    mkdirSync(join(dir, ".gemini"), { recursive: true });
    mkdirSync(join(dir, ".moonvane", "surfaces"), { recursive: true });
    writeFileSync(join(dir, ".gemini", "settings.json"), "{ invalid json");
    writeFileSync(
      join(dir, ".gemini", "mcp.json"),
      JSON.stringify({ mcpServers: { remote: { url: "https://mcp.example.com" }, empty: {} } }),
    );
    writeFileSync(join(dir, ".moonvane", "surfaces", "demo.kdl"), 'surface "demo" { text "hi" }\n');
    const fsSettings = antigravityFolderSettings(dir);
    expect(fsSettings.unreadable.length).toBe(1);
    expect(fsSettings.mcpServers).toEqual([
      { name: "remote", run: "https://mcp.example.com" },
      { name: "empty", run: "" },
    ]);
    const fpBeforeEdit = antigravityTrustFingerprint(dir);
    expect(fpBeforeEdit).toMatch(/^[0-9a-f]{64}$/);
    // Editing or adding templates in `.moonvane/surfaces` must not invalidate Antigravity folder trust.
    writeFileSync(join(dir, ".moonvane", "surfaces", "demo.kdl"), 'surface "demo" { text "updated" }\n');
    writeFileSync(join(dir, ".moonvane", "surfaces", "second.kdl"), 'surface "second" { text "two" }\n');
    expect(antigravityTrustFingerprint(dir)).toBe(fpBeforeEdit);

    // `antigravityFingerprintsBeforeKit` matches before and after `.moonvane/surfaces` is created.
    const kitDir = mkdtempSync(join(tmpdir(), "moonvane-agy-kit-"));
    onTestFinished(() => rmSync(kitDir, { recursive: true, force: true }));
    writeFileSync(join(kitDir, "GEMINI.md"), "Be brief.\n");
    const beforeKit = antigravityFingerprintsBeforeKit(kitDir);
    expect(beforeKit.now).toBe(antigravityTrustFingerprint(kitDir));
    mkdirSync(join(kitDir, ".moonvane", "surfaces"), { recursive: true });
    writeFileSync(join(kitDir, ".moonvane", "surfaces", "one.kdl"), 'surface "one" { text "hi" }\n');
    expect(beforeKit.withKit).toBe(antigravityTrustFingerprint(kitDir));

    // Hosted `call_mcp_tool` auto-allows via `fromMoonVaneMcp` without opening an approval card.
    const openedCards: unknown[] = [];
    const mcpCards = new CardBroker(
      { onCard: (c) => openedCards.push(c), onClosed: () => undefined, onAlways: () => undefined },
      MOONVANE_AUTO_ALLOWED_TOOLS,
      dir,
      () => [],
    );
    const localGroups = [
      {
        name: "kladler_ui",
        version: "1.0.0",
        tools: [{ name: "surface_open", description: "", inputSchema: {}, handler: async () => ({ content: [] }) }],
      },
    ];
    const mcpRes = await handleAcpPermission(
      {
        sessionId: "s1",
        toolCall: {
          toolCallId: "tc-mcp-1",
          name: "call_mcp_tool",
          title: "MCP Tool surface_open",
          kind: "execute",
          rawInput: { ServerName: "kladler_ui", ToolName: "surface_open", Arguments: { dsl: 'surface "a" {}' } },
        },
        options: [
          { optionId: "allow", name: "Allow", kind: "allow_once" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      },
      { cards: mcpCards, localGroups, asksToSend: false, scheduled: false, readOnly: false },
      ac.signal,
    );
    expect(mcpRes).toEqual({ outcome: { outcome: "selected", optionId: "allow" } });
    expect(openedCards).toHaveLength(0);

    // History store edge cases: missing directory / corrupt JSON / miss / truncation.
    const emptyDir = join(dir, "missing-history");
    expect(listAntigravityHistory(emptyDir)).toEqual([]);
    expect(antigravityHistorySession("nope", emptyDir)).toBeNull();
    expect(antigravityHistoryMessages("nope", 10, emptyDir)).toBeNull();
    expect(antigravityHistoryPreview("nope", emptyDir)).toBeNull();
    expect(searchAntigravityHistory(["nope"], "   ", emptyDir)).toEqual([]);
    recordAntigravitySession({ sessionId: "", cwd: dir }, emptyDir);
    recordAntigravitySession(
      {
        sessionId: "s-long",
        cwd: dir,
        firstPrompt: "First question",
        messages: [
          { id: "m1", role: "user", parts: [{ type: "text", content: "x".repeat(500) }] },
          {
            id: "m2",
            role: "assistant",
            parts: [{ type: "text", content: "prefix " + "needle" + " suffix ".repeat(30) }],
          },
        ],
      },
      emptyDir,
    );
    expect(antigravityHistoryPreview("s-long", emptyDir)?.first?.endsWith("…")).toBe(true);
    expect(searchAntigravityHistory(["s-long"], "needle", emptyDir)[0]?.snippet).toContain("needle");
  });

  it("exercises AntigravityProvider resume/load fallback, fork, control methods, beforeTurn, images, and read-only resume", async () => {
    const cwd = mkdtempSync(join(tmpdir(), "moonvane-agy-ctrl-"));
    onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
    const script = join(cwd, "fake-agy-ctrl.mjs");
    writeFileSync(
      script,
      `
import { createInterface } from "node:readline";
const send = (m) => process.stdout.write(JSON.stringify(m) + "\\n");
const notify = (method, params) => send({ jsonrpc: "2.0", method, params });
createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  const { id, method, params } = JSON.parse(line);
  if (method === "initialize") return send({ jsonrpc: "2.0", id, result: { protocolVersion: 1 } });
  if (method === "session/resume") return send({ jsonrpc: "2.0", id, error: { code: -32601, message: "no resume" } });
  if (method === "session/load" || method === "session/fork" || method === "session/new") {
    return send({
      jsonrpc: "2.0",
      id,
      result: {
        sessionId: params.sessionId ?? "new-1",
        modes: { currentModeId: "default" },
        models: { currentModelId: "gemini-3-flash", availableModels: [{ modelId: "gemini-3-flash", name: "Flash" }] },
      },
    });
  }
  if (method === "session/set_mode" || method === "session/set_config_option") {
    return send({ jsonrpc: "2.0", id, result: {} });
  }
  if (method === "session/prompt") {
    const text = params.prompt.find((b) => b.type === "text")?.text ?? "";
    const hasImg = params.prompt.some((b) => b.type === "image");
    const reply = text.includes("ARRAY_JSON") ? "[1, 2, 3]" : "got:" + text + ":img=" + hasImg;
    notify("session/update", {
      sessionId: params.sessionId,
      update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: reply } },
    });
    return send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
  }
});
`,
    );

    const cards = new CardBroker(
      { onCard: () => undefined, onClosed: () => undefined, onAlways: () => undefined },
      MOONVANE_AUTO_ALLOWED_TOOLS,
      cwd,
      () => [],
    );
    let reply = "";
    const provider = createAntigravityProvider({ command: process.execPath, args: [script] });
    const agent = provider.createAgent(
      {
        cwd,
        resume: { id: "resumed-1", fork: false },
        forkOf: null,
        trusted: true,
        readOnly: false,
        coordinator: false,
        permissionMode: "auto",
        model: "gemini-3-pro",
        cards,
        threadId: "th-ctrl",
        feature: { toolGroups: [], prompt: "extra", beforeTurn: [async () => "hook-ctx"] },
      },
      {
        onReady: () => undefined,
        onChunk: (c) => {
          if (c.type === "TEXT_MESSAGE_CONTENT") reply += c.delta;
        },
        onSessionId: () => undefined,
        onAuthFailed: () => undefined,
        onBusy: () => undefined,
        onExit: () => undefined,
      },
    );
    onTestFinished(() => agent.close());
    await agent.start();
    const control = agent.control;
    expect(control).toBeDefined();
    expect(await control?.models()).toHaveLength(1);
    await expect(control?.setEffort("high")).rejects.toThrow(/Effort levels/);
    await control?.setModel("gemini-3-flash");
    await control?.setMode("plan");
    await agent.interrupt();
    agent.send("hello", "r1", [{ data: "AAAA", mimeType: "image/png" }]);
    await new Promise((r) => setTimeout(r, 150));
    expect(reply).toContain("hook-ctx");
    expect(reply).toContain(":img=true");

    // Read-only with resume fallback + fork + array schema validation.
    const roResumed = await runAntigravityReadOnly(
      {
        kind: "earlier-session",
        cwd,
        resume: "resumed-1",
        prompt: "ARRAY_JSON",
        schema: { type: "array" },
        timeoutMs: 10_000,
        what: "Ask",
        provider: "antigravity",
      },
      { command: process.execPath, args: [script] },
    );
    expect(roResumed.structuredOutput).toEqual([1, 2, 3]);

    const roForked = await runAntigravityReadOnly(
      {
        kind: "handoff",
        cwd,
        resume: "resumed-1",
        forkSession: true,
        prompt: "ARRAY_JSON",
        schema: { type: "array" },
        timeoutMs: 10_000,
        what: "Handoff",
        provider: "antigravity",
      },
      { command: process.execPath, args: [script] },
    );
    expect(roForked.structuredOutput).toEqual([1, 2, 3]);
  });

  it("offers wider Always patterns and matches saved patterns on ACP shell and edit requests", async () => {
    const dir = mkdtempSync(join(tmpdir(), "moonvane-agy-wider-"));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));

    const opened: Card[] = [];
    const cards = new CardBroker(
      { onCard: (c) => opened.push(c), onClosed: () => undefined, onAlways: () => undefined },
      MOONVANE_AUTO_ALLOWED_TOOLS,
      dir,
      () => [],
    );
    const bridge = { cards, localGroups: [], asksToSend: false, scheduled: false, readOnly: false };
    const options = [
      { optionId: "once", name: "Allow once", kind: "allow_once" as const },
      { optionId: "deny", name: "Deny", kind: "reject_once" as const },
    ];
    const ac = new AbortController();

    const first = handleAcpPermission(
      {
        sessionId: "s1",
        toolCall: {
          toolCallId: "t1",
          title: "run_command",
          kind: "execute",
          rawInput: { CommandLine: "git ls-remote --heads origin" },
        },
        options,
      },
      bridge,
      ac.signal,
    );
    const card = opened[0] as ApprovalCard | undefined;
    expect(card?.kind).toBe("approval");
    expect(card?.rule).toBe("git ls-remote --heads origin");
    expect(card?.exact).toBe(true);
    expect(card?.wider?.map((k) => k.text)).toEqual(["git ls-remote *"]);

    const widerKey = card?.wider?.[0]?.key;
    expect(cards.answer(card?.id ?? "", { decision: "always", wider: widerKey })).toBe(true);
    expect(await first).toEqual({ outcome: { outcome: "selected", optionId: "once" } });

    // A later command matching the saved wider pattern passes without opening another card.
    const second = await handleAcpPermission(
      {
        sessionId: "s1",
        toolCall: {
          toolCallId: "t2",
          title: "run_command",
          kind: "execute",
          rawInput: { CommandLine: "git ls-remote --tags origin" },
        },
        options,
      },
      bridge,
      ac.signal,
    );
    expect(second).toEqual({ outcome: { outcome: "selected", optionId: "once" } });
    expect(opened).toHaveLength(1);

    // Workspace edits get the shared "file edits" kind rather than exact-call-only.
    const edit = handleAcpPermission(
      {
        sessionId: "s1",
        toolCall: {
          toolCallId: "t3",
          title: "edit_file",
          kind: "edit",
          rawInput: { TargetFile: join(dir, "a.ts"), TargetContent: "a", ReplacementContent: "b" },
        },
        options,
      },
      bridge,
      ac.signal,
    );
    const editCard = opened[1] as ApprovalCard | undefined;
    expect(editCard?.rule).toBe("file edits");
    expect(cards.answer(editCard?.id ?? "", { decision: "always" })).toBe(true);
    expect(await edit).toEqual({ outcome: { outcome: "selected", optionId: "once" } });
  });

  it("auto-approves ordinary workspace edits under acceptEdits while still gating guarded, outside, and send calls", async () => {
    const dir = mkdtempSync(join(tmpdir(), "moonvane-agy-accept-edits-"));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));

    const opened: Card[] = [];
    const cards = new CardBroker(
      { onCard: (c) => opened.push(c), onClosed: () => undefined, onAlways: () => undefined },
      MOONVANE_AUTO_ALLOWED_TOOLS,
      dir,
      () => [],
    );
    const bridge = {
      cards,
      localGroups: [],
      asksToSend: true,
      scheduled: false,
      readOnly: false,
      acceptEdits: true,
      cwd: dir,
    };
    const options = [
      { optionId: "once", name: "Allow once", kind: "allow_once" as const },
      { optionId: "deny", name: "Deny", kind: "reject_once" as const },
    ];
    const ac = new AbortController();

    // Ordinary Edit and Write inside the workspace auto-approve with allow_once and no card.
    expect(
      await handleAcpPermission(
        {
          sessionId: "s1",
          toolCall: {
            toolCallId: "e1",
            title: "replace_file_content",
            kind: "edit",
            rawInput: { TargetFile: join(dir, "src/app.ts"), TargetContent: "a", ReplacementContent: "b" },
          },
          options,
        },
        bridge,
        ac.signal,
      ),
    ).toEqual({ outcome: { outcome: "selected", optionId: "once" } });

    expect(
      await handleAcpPermission(
        {
          sessionId: "s1",
          toolCall: {
            toolCallId: "w1",
            title: "write_to_file",
            kind: "edit",
            rawInput: { TargetFile: join(dir, "src/new.ts"), CodeContent: "export const x = 1;" },
          },
          options,
        },
        bridge,
        ac.signal,
      ),
    ).toEqual({ outcome: { outcome: "selected", optionId: "once" } });
    expect(opened).toHaveLength(0);

    // Guarded files (.mcp.json) still prompt.
    const guarded = handleAcpPermission(
      {
        sessionId: "s1",
        toolCall: {
          toolCallId: "g1",
          title: "edit_file",
          kind: "edit",
          rawInput: { TargetFile: join(dir, ".mcp.json"), TargetContent: "{}", ReplacementContent: '{"a":1}' },
        },
        options,
      },
      bridge,
      ac.signal,
    );
    expect(opened).toHaveLength(1);
    cards.answer(opened[0]?.id ?? "", { decision: "deny" });
    expect(await guarded).toEqual({ outcome: { outcome: "selected", optionId: "deny" } });

    // Outside-workspace files still prompt.
    const outside = handleAcpPermission(
      {
        sessionId: "s1",
        toolCall: {
          toolCallId: "o1",
          title: "edit_file",
          kind: "edit",
          rawInput: { TargetFile: join(dir, "..", "outside.ts"), TargetContent: "a", ReplacementContent: "b" },
        },
        options,
      },
      bridge,
      ac.signal,
    );
    expect(opened).toHaveLength(2);
    cards.answer(opened[1]?.id ?? "", { decision: "deny" });
    expect(await outside).toEqual({ outcome: { outcome: "selected", optionId: "deny" } });

    // Send commands still prompt under asksToSend.
    const push = handleAcpPermission(
      {
        sessionId: "s1",
        toolCall: {
          toolCallId: "p1",
          title: "run_command",
          kind: "execute",
          rawInput: { CommandLine: "git push origin main" },
        },
        options,
      },
      bridge,
      ac.signal,
    );
    expect(opened).toHaveLength(3);
    cards.answer(opened[2]?.id ?? "", { decision: "deny" });
    expect(await push).toEqual({ outcome: { outcome: "selected", optionId: "deny" } });

    // Read-only still denies edits even if acceptEdits is passed.
    expect(
      await handleAcpPermission(
        {
          sessionId: "s1",
          toolCall: {
            toolCallId: "r1",
            title: "edit_file",
            kind: "edit",
            rawInput: { TargetFile: join(dir, "src/app.ts"), TargetContent: "a", ReplacementContent: "b" },
          },
          options,
        },
        { ...bridge, readOnly: true },
        ac.signal,
      ),
    ).toEqual({ outcome: { outcome: "selected", optionId: "deny" } });
    expect(opened).toHaveLength(3);
  });
});
