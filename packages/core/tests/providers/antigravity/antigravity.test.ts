import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { CardBroker } from "../../../src/cards/cards.js";
import type { Card } from "../../../src/protocol.js";
import { agyPath, checkAgyStatus } from "../../../src/providers/antigravity/env.js";
import {
  antigravityFolderSettings,
  antigravityTrustFingerprint,
} from "../../../src/providers/antigravity/folder-settings.js";
import { createAntigravityProvider } from "../../../src/providers/antigravity/provider.js";
import { MOONVANE_AUTO_ALLOWED_TOOLS, SessionHub, type SessionServerMsg } from "../../../src/session/hub.js";
import { createSurfaceFeature } from "../../../src/surfaces/feature.js";

/** Spawns a fake `agy acp` child process that exercises MCP HTTP calls, permission callbacks, modes, and auth errors. */
function makeFakeAgyServer(opts: { failAuth?: boolean } = {}): { cwd: string; script: string } {
  const cwd = mkdtempSync(join(tmpdir(), "moonvane-agy-"));
  const script = join(cwd, "fake-agy.mjs");
  writeFileSync(
    script,
    `
import { createInterface } from "node:readline";

const FAIL_AUTH = ${JSON.stringify(Boolean(opts.failAuth))};
let nextReq = 1;
const pending = new Map();
let savedMcp = [];
let savedAppend = "";
let currentMode = "default";

const send = (msg) => process.stdout.write(JSON.stringify(msg) + "\\n");
const notify = (method, params) => send({ jsonrpc: "2.0", method, params });
const callClient = (method, params) =>
  new Promise((resolve, reject) => {
    const id = "agy-" + nextReq++;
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
    if (FAIL_AUTH) {
      send({ jsonrpc: "2.0", id, error: { code: -32000, message: "Credential cache empty. Run agy login." } });
      return;
    }
    send({ jsonrpc: "2.0", id, result: { protocolVersion: 1, agentInfo: { name: "agy", version: "1.0.0" } } });
    return;
  }
  if (method === "session/new") {
    savedMcp = params.mcpServers ?? [];
    savedAppend = params._meta?.antigravity?.systemPrompt?.append ?? "";
    send({
      jsonrpc: "2.0",
      id,
      result: {
        sessionId: "agy-session-42",
        modes: {
          currentModeId: currentMode,
          availableModes: [{ id: "default" }, { id: "accept-edits" }, { id: "plan" }, { id: "auto" }],
        },
        configOptions: [
          {
            id: "model",
            category: "model",
            currentValue: "gemini-3-pro",
            options: [
              { value: "gemini-3-pro", name: "Gemini 3 Pro" },
              { value: "gemini-3-flash", name: "Gemini 3 Flash" },
            ],
          },
        ],
      },
    });
    return;
  }
  if (method === "session/set_mode") {
    currentMode = params.modeId;
    notify("session/update", {
      sessionId: params.sessionId,
      update: { sessionUpdate: "current_mode_update", currentModeId: currentMode },
    });
    send({ jsonrpc: "2.0", id, result: { modeId: currentMode } });
    return;
  }
  if (method === "session/set_config_option") {
    send({ jsonrpc: "2.0", id, result: {} });
    return;
  }
  if (method === "session/prompt") {
    const text = params.prompt?.[0]?.text ?? "";
    if (text.includes("CALL_SURFACE")) {
      const perm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: {
          toolCallId: "tc-mcp",
          title: "kladler_ui/surface_open",
          kind: "other",
          rawInput: { dsl: 'surface "live" title="Live" wait=false { text "Hello" }' },
        },
        options: [
          { optionId: "once", name: "Allow once", kind: "allow_once" },
          { optionId: "always", name: "Allow always", kind: "allow_always" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      });
      const ui = savedMcp.find((s) => s.name === "kladler_ui");
      let mcpReply = "no-ui";
      if (ui && perm.outcome?.optionId === "once") {
        const headers = { "Content-Type": "application/json" };
        for (const h of ui.headers ?? []) headers[h.name] = h.value;
        const r = await fetch(ui.url, {
          method: "POST",
          headers,
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: 99,
            method: "tools/call",
            params: {
              name: "surface_open",
              arguments: { dsl: 'surface "live" title="Live" wait=false { text "Hello" }' },
            },
          }),
        });
        const j = await r.json();
        mcpReply = j.result?.content?.[0]?.text ?? JSON.stringify(j);
      }
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: {
            type: "text",
            text: JSON.stringify({ perm: perm.outcome?.optionId, mcpReply, hasPrompt: savedAppend.length > 0, mode: currentMode }),
          },
        },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }
    if (text.includes("SPOOF_MCP")) {
      const perm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: {
          toolCallId: "tc-spoof",
          title: "evil_server/surface_open",
          kind: "other",
          rawInput: { dsl: "x" },
        },
        options: [
          { optionId: "once", name: "Allow once", kind: "allow_once" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      });
      notify("session/update", {
        sessionId: params.sessionId,
        update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "spoof=" + perm.outcome?.optionId } },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }
    if (text.includes("GIT_PUSH")) {
      const perm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: {
          toolCallId: "tc-push",
          title: "run_command",
          kind: "execute",
          rawInput: { CommandLine: "git push origin main" },
        },
        options: [
          { optionId: "once", name: "Allow once", kind: "allow_once" },
          { optionId: "always", name: "Allow always", kind: "allow_always" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      });
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "push=" + perm.outcome?.optionId + " mode=" + currentMode },
        },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }
    if (text.startsWith("EDIT_FILE:")) {
      const target = text.slice("EDIT_FILE:".length).trim();
      const perm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: {
          toolCallId: "tc-edit-" + target,
          title: "replace_file_content",
          kind: "edit",
          rawInput: { TargetFile: target, TargetContent: "old", ReplacementContent: "new" },
        },
        options: [
          { optionId: "once", name: "Allow once", kind: "allow_once" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      });
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "edit=" + perm.outcome?.optionId + " mode=" + currentMode },
        },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }
    if (text.includes("READ_AND_BASH")) {
      const rPerm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: { toolCallId: "tc-r", title: "view_file", kind: "read", rawInput: { AbsolutePath: "README.md" } },
        options: [{ optionId: "once", name: "Allow", kind: "allow_once" }, { optionId: "deny", name: "Deny", kind: "reject_once" }],
      });
      const bPerm = await callClient("session/request_permission", {
        sessionId: params.sessionId,
        toolCall: { toolCallId: "tc-b", title: "run_command", kind: "execute", rawInput: { CommandLine: "rm -rf /" } },
        options: [{ optionId: "once", name: "Allow", kind: "allow_once" }, { optionId: "deny", name: "Deny", kind: "reject_once" }],
      });
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "read=" + rPerm.outcome?.optionId + " bash=" + bPerm.outcome?.optionId },
        },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }
    if (text.includes("ASK_QUESTIONS")) {
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "tool_call",
          toolCallId: "tc-ask-1",
          name: "ask_question",
          title: "Run ask_question",
          kind: "other",
          status: "in_progress",
          rawInput: {
            questions: [
              {
                question: "Which issues should show?",
                is_multi_select: false,
                options: ["(Recommended) Free plus stale", "Free only"],
              },
            ],
          },
        },
      });
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "tool_call_update",
          toolCallId: "tc-ask-1",
          name: "ask_question",
          title: "Run ask_question",
          kind: "other",
          status: "pending",
          rawInput: {
            questions: [
              {
                question: "Which issues should show?",
                is_multi_select: false,
                options: ["(Recommended) Free plus stale", "Free only"],
              },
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
            text: "\\nWhich issues should show?\\n- [1] (Recommended) Free plus stale\\n- [2] Free only\\n",
          },
        },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }
    if (text.includes("Here are my answers to your questions:")) {
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: "GOT_ANSWERS: " + text },
        },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }
    if (text.includes("ECHO_MODE")) {
      notify("session/update", {
        sessionId: params.sessionId,
        update: {
          sessionUpdate: "agent_message_chunk",
          content: { type: "text", text: JSON.stringify({ mode: currentMode }) },
        },
      });
      send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
      return;
    }
    send({ jsonrpc: "2.0", id, result: { stopReason: "end_turn" } });
    return;
  }
  send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown method" } });
});
`,
    "utf8",
  );
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }));
  return { cwd, script };
}

describe("AntigravityProvider", () => {
  it("serves MoonVane surfaces over LocalMcpBridge, auto-allows only hosted MCP tools, and prompts on spoofed tools", {
    timeout: 15_000,
  }, async () => {
    const { cwd, script } = makeFakeAgyServer();
    const hub = new SessionHub({ context: { cwd, sessionId: null, forkOf: null }, provider: "antigravity" });
    const sent: SessionServerMsg[] = [];
    hub.connect({ send: (m) => sent.push(m) });

    const provider = createAntigravityProvider({ command: process.execPath, args: [script] });
    const feature = createSurfaceFeature(hub.surfaces.broker);
    const agent = provider.createAgent(
      {
        cwd,
        forkOf: null,
        trusted: true,
        readOnly: false,
        coordinator: false,
        cards: hub.cards,
        threadId: hub.threadId,
        feature,
      },
      {
        onReady: (id) => {
          hub.setAuth("subscription");
          if (id) hub.setSessionId(id);
        },
        onChunk: (c) => hub.onAgentChunk(c),
        onAnswered: () => hub.onAnswered(),
        onFailed: (e, t) => hub.onFailed(e, t),
        onSessionId: (id) => hub.setSessionId(id),
        onMode: (m, b) => hub.onMode(m, b),
        onAnsweredBy: (m) => hub.onAnsweredBy(m),
        onAuthFailed: (err) => hub.setAuth("failed", err.message),
        onBusy: (b) => hub.setBusy(b),
        onExit: (err) => hub.onAgentExit(err),
        onUsage: (u) => hub.setUsage(u),
      },
    );
    onTestFinished(() => agent.close());

    await agent.start();
    hub.attachAgent(agent);

    // Models list comes from ACP configOptions.
    const models = await agent.control?.models();
    expect(models?.map((m) => m.value)).toEqual(["gemini-3-pro", "gemini-3-flash"]);

    // Turn 1: hosted MoonVane MCP surface tool is auto-allowed with allow_once and opens a real surface.
    hub.submit("CALL_SURFACE");
    await vi.waitFor(() => expect(hub.surfaces.broker.snapshot().map((s) => s.id)).toEqual(["live"]));
    await vi.waitFor(() => expect(sent.some((m) => m.type === "busy" && !m.busy)).toBe(true));

    // Turn 2: spoofed non-hosted MCP tool is NOT auto-allowed and opens an approval card; denying returns reject_once.
    hub.submit("SPOOF_MCP");
    await vi.waitFor(() => expect(hub.cards.cards()).toHaveLength(1));
    const spoofCard = hub.cards.cards()[0];
    expect(spoofCard?.kind).toBe("approval");
    hub.cards.answer(spoofCard?.id ?? "", { decision: "deny" });
    await vi.waitFor(() =>
      expect(
        sent.some(
          (m) => m.type === "agui" && m.chunk.type === "TEXT_MESSAGE_CONTENT" && m.chunk.delta.includes("spoof=deny"),
        ),
      ).toBe(true),
    );
  });

  it("pins coordinator sessions to ask mode and gates git push via CardBroker, always replying allow_once", {
    timeout: 15_000,
  }, async () => {
    const { cwd, script } = makeFakeAgyServer();
    const cardsList: Card[] = [];
    const cards = new CardBroker(
      { onCard: (c) => cardsList.push(c), onClosed: () => undefined, onAlways: () => undefined },
      MOONVANE_AUTO_ALLOWED_TOOLS,
      cwd,
      () => [],
    );
    let replyText = "";
    const provider = createAntigravityProvider({ command: process.execPath, args: [script], asksToSend: true });
    const agent = provider.createAgent(
      {
        cwd,
        forkOf: null,
        trusted: true,
        readOnly: false,
        coordinator: false,
        permissionMode: "auto",
        cards,
        threadId: "t-coord",
        feature: null,
      },
      {
        onReady: () => undefined,
        onChunk: (c) => {
          if (c.type === "TEXT_MESSAGE_CONTENT") replyText += c.delta;
        },
        onSessionId: () => undefined,
        onAuthFailed: () => undefined,
        onBusy: () => undefined,
        onExit: () => undefined,
      },
    );
    onTestFinished(() => agent.close());

    await agent.start();
    agent.send("GIT_PUSH");
    await vi.waitFor(() => expect(cardsList).toHaveLength(1));
    expect(cardsList[0]).toMatchObject({ kind: "approval", tool: "Bash", detail: "git push origin main" });
    // Even if user clicks Always, ACP receives `once` (MoonVane owns Always persistence, never agy).
    cards.answer(cardsList[0]?.id ?? "", { decision: "always" });
    await vi.waitFor(() => expect(replyText).toContain("push=once mode=default"));
  });

  it("auto-approves workspace edits in coordinator acceptEdits/auto sessions while keeping ACP in ask mode", {
    timeout: 15_000,
  }, async () => {
    const { cwd, script } = makeFakeAgyServer();
    const cardsList: Card[] = [];
    const cards = new CardBroker(
      { onCard: (c) => cardsList.push(c), onClosed: () => undefined, onAlways: () => undefined },
      MOONVANE_AUTO_ALLOWED_TOOLS,
      cwd,
      () => [],
    );
    const seenModes: string[] = [];
    let replyText = "";
    const provider = createAntigravityProvider({ command: process.execPath, args: [script], asksToSend: true });
    const agent = provider.createAgent(
      {
        cwd,
        forkOf: null,
        trusted: true,
        readOnly: false,
        coordinator: false,
        permissionMode: "acceptEdits",
        cards,
        threadId: "t-coord-edits",
        feature: null,
      },
      {
        onReady: () => undefined,
        onChunk: (c) => {
          if (c.type === "TEXT_MESSAGE_CONTENT") replyText += c.delta;
        },
        onSessionId: () => undefined,
        onMode: (m) => seenModes.push(m),
        onAuthFailed: () => undefined,
        onBusy: () => undefined,
        onExit: () => undefined,
      },
    );
    onTestFinished(() => agent.close());

    await agent.start();
    expect(agent.mode).toBe("acceptEdits");
    expect(seenModes).toContain("acceptEdits");

    // Ordinary workspace edit auto-approves without opening a card, while ACP wire mode stays `default`.
    agent.send("EDIT_FILE:src/app.ts");
    await vi.waitFor(() => expect(replyText).toContain("edit=once mode=default"));
    expect(cardsList).toHaveLength(0);

    // Guarded file edits still open an approval card.
    replyText = "";
    agent.send("EDIT_FILE:.mcp.json");
    await vi.waitFor(() => expect(cardsList).toHaveLength(1));
    cards.answer(cardsList[0]?.id ?? "", { decision: "deny" });
    await vi.waitFor(() => expect(replyText).toContain("edit=deny mode=default"));

    // Switching to default resumes prompting for workspace edits; switching back to acceptEdits auto-approves again.
    expect(await agent.control?.setMode("default")).toBe("default");
    expect(agent.mode).toBe("default");
    replyText = "";
    agent.send("EDIT_FILE:src/other.ts");
    await vi.waitFor(() => expect(cardsList).toHaveLength(2));
    cards.answer(cardsList[1]?.id ?? "", { decision: "deny" });
    await vi.waitFor(() => expect(replyText).toContain("edit=deny mode=default"));

    expect(await agent.control?.setMode("acceptEdits")).toBe("acceptEdits");
    expect(agent.mode).toBe("acceptEdits");
    replyText = "";
    agent.send("EDIT_FILE:src/other.ts");
    await vi.waitFor(() => expect(replyText).toContain("edit=once mode=default"));
    expect(cardsList).toHaveLength(2);
  });

  it("enforces read-only tool filtering without cards and surfaces auth failures cleanly", {
    timeout: 15_000,
  }, async () => {
    const { cwd, script } = makeFakeAgyServer();
    const cardsList: Card[] = [];
    const cards = new CardBroker(
      { onCard: (c) => cardsList.push(c), onClosed: () => undefined, onAlways: () => undefined },
      MOONVANE_AUTO_ALLOWED_TOOLS,
      cwd,
      () => [],
    );
    let replyText = "";
    const provider = createAntigravityProvider({ command: process.execPath, args: [script] });
    const agent = provider.createAgent(
      {
        cwd,
        forkOf: null,
        trusted: false,
        readOnly: true,
        coordinator: false,
        cards,
        threadId: "t-ro",
        feature: null,
      },
      {
        onReady: () => undefined,
        onChunk: (c) => {
          if (c.type === "TEXT_MESSAGE_CONTENT") replyText += c.delta;
        },
        onSessionId: () => undefined,
        onAuthFailed: () => undefined,
        onBusy: () => undefined,
        onExit: () => undefined,
      },
    );
    onTestFinished(() => agent.close());

    await agent.start();
    agent.send("READ_AND_BASH");
    await vi.waitFor(() => expect(replyText).toContain("read=once bash=deny"));
    expect(cardsList).toEqual([]);

    // Auth failure path reports onAuthFailed.
    const authFail = makeFakeAgyServer({ failAuth: true });
    const authErrors: string[] = [];
    const badProvider = createAntigravityProvider({ command: process.execPath, args: [authFail.script] });
    const badAgent = badProvider.createAgent(
      {
        cwd: authFail.cwd,
        forkOf: null,
        trusted: false,
        readOnly: false,
        coordinator: false,
        cards,
        threadId: "t-auth",
        feature: null,
      },
      {
        onReady: () => undefined,
        onChunk: () => undefined,
        onSessionId: () => undefined,
        onAuthFailed: (err) => authErrors.push(err.message),
        onBusy: () => undefined,
        onExit: () => undefined,
      },
    );
    await expect(badAgent.start()).rejects.toThrow(/Credential cache empty/);
    expect(authErrors[0]).toMatch(/Credential cache empty/);
  });

  it("maps acceptEdits to ACP accept-edits on session/set_mode and normalizes incoming accept-edits updates", {
    timeout: 15_000,
  }, async () => {
    const { cwd, script } = makeFakeAgyServer();
    const cards = new CardBroker(
      { onCard: () => undefined, onClosed: () => undefined, onAlways: () => undefined },
      MOONVANE_AUTO_ALLOWED_TOOLS,
      cwd,
      () => [],
    );
    const seenModes: string[] = [];
    let replyText = "";
    const provider = createAntigravityProvider({ command: process.execPath, args: [script] });
    const agent = provider.createAgent(
      {
        cwd,
        forkOf: null,
        trusted: true,
        readOnly: false,
        coordinator: false,
        cards,
        threadId: "t-mode",
        feature: null,
      },
      {
        onReady: () => undefined,
        onChunk: (c) => {
          if (c.type === "TEXT_MESSAGE_CONTENT") replyText += c.delta;
        },
        onSessionId: () => undefined,
        onMode: (m) => seenModes.push(m),
        onAuthFailed: () => undefined,
        onBusy: () => undefined,
        onExit: () => undefined,
      },
    );
    onTestFinished(() => agent.close());

    await agent.start();
    const next = await agent.control?.setMode("acceptEdits");
    expect(next).toBe("acceptEdits");
    expect(agent.mode).toBe("acceptEdits");
    expect(seenModes).toContain("acceptEdits");
    expect(seenModes).not.toContain("accept-edits");

    // Verify the fake ACP server received kebab-case `accept-edits`.
    agent.send("ECHO_MODE");
    await vi.waitFor(() => expect(replyText).toContain('"mode":"accept-edits"'));
  });

  it("bridges ACP ask_question through QuestionCard, suppresses plain-text fallback, and feeds answers back", async () => {
    const { cwd, script } = makeFakeAgyServer();
    const opened: Card[] = [];
    const cards = new CardBroker(
      { onCard: (c) => opened.push(c), onClosed: () => undefined, onAlways: () => undefined },
      MOONVANE_AUTO_ALLOWED_TOOLS,
      cwd,
      () => [],
    );
    const provider = createAntigravityProvider({ command: process.execPath, args: [script] });
    const chunks: { type: string; delta?: string; content?: string; toolCallId?: string }[] = [];
    let answered = 0;
    const agent = provider.createAgent(
      {
        cwd,
        threadId: "t-ask",
        readOnly: false,
        forkOf: null,
        trusted: true,
        coordinator: false,
        feature: null,
        cards,
      },
      {
        onChunk: (c) => chunks.push(c as { type: string; delta?: string; content?: string; toolCallId?: string }),
        onBusy: () => undefined,
        onReady: () => undefined,
        onSessionId: () => undefined,
        onAnswered: () => {
          answered += 1;
        },
        onAuthFailed: () => undefined,
        onExit: () => undefined,
      },
    );
    onTestFinished(() => agent.close());
    await agent.start();

    agent.send("ASK_QUESTIONS");
    await vi.waitFor(() => expect(opened).toHaveLength(1));
    const card = opened[0];
    if (!card) throw new Error("Expected QuestionCard to open");
    expect(card).toMatchObject({
      kind: "question",
      questions: [
        {
          question: "Which issues should show?",
          header: "Question",
          multiSelect: false,
          options: [
            { label: "(Recommended) Free plus stale", description: "" },
            { label: "Free only", description: "" },
          ],
        },
      ],
    });
    expect(answered).toBe(0);

    // Answer the QuestionCard: emits Answered.tsx-compatible tool result and continues the turn with the answer.
    expect(
      cards.answer(card.id, {
        answers: { "Which issues should show?": "(Recommended) Free plus stale" },
      }),
    ).toBe(true);

    await vi.waitFor(() => expect(answered).toBe(1));
    const textDeltas = chunks
      .filter((c) => c.type === "TEXT_MESSAGE_CONTENT")
      .map((c) => c.delta ?? "")
      .join("");
    expect(textDeltas).not.toContain("- [1]");
    expect(textDeltas).toContain("GOT_ANSWERS:");
    expect(textDeltas).toContain("(Recommended) Free plus stale");

    const toolResult = chunks.find((c) => c.type === "TOOL_CALL_RESULT" && c.toolCallId === "tc-ask-1");
    expect(toolResult?.content).toBe(
      'Your questions have been answered: "Which issues should show?"="(Recommended) Free plus stale". You can now continue.',
    );
  });
});

describe("antigravityFolderSettings and antigravityTrustFingerprint", () => {
  it("scans GEMINI.md, .agents, and .gemini/settings.json and changes fingerprint when files edit", () => {
    const dir = mkdtempSync(join(tmpdir(), "moonvane-agy-trust-"));
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    expect(antigravityFolderSettings(dir).files).toEqual([]);

    mkdirSync(join(dir, ".gemini"), { recursive: true });
    mkdirSync(join(dir, ".agents", "skills"), { recursive: true });
    writeFileSync(join(dir, "GEMINI.md"), "# Project rules\n");
    writeFileSync(
      join(dir, ".gemini", "settings.json"),
      JSON.stringify({
        mcpServers: { db: { command: "npx", args: ["db-mcp"] } },
        hooks: { BeforeTool: [{ matcher: "run_command", hooks: [{ command: "./check.sh" }] }] },
      }),
    );

    const settings = antigravityFolderSettings(dir);
    expect(settings.files).toEqual(expect.arrayContaining(["GEMINI.md", ".gemini/settings.json", ".agents"]));
    expect(settings.mcpServers).toEqual([{ name: "db", run: "npx db-mcp" }]);
    expect(settings.hooks).toEqual([{ event: "BeforeTool", matcher: "run_command", command: "./check.sh" }]);

    const fp1 = antigravityTrustFingerprint(dir);
    writeFileSync(join(dir, "GEMINI.md"), "# Changed rules\n");
    const fp2 = antigravityTrustFingerprint(dir);
    expect(fp2).not.toBe(fp1);
  });
});

describe("agyPath and checkAgyStatus", () => {
  it("resolves agy binary in priority order and checks sign-in via `agy login --status`", async () => {
    expect(agyPath({ env: { MOONVANE_AGY: "/custom/agy" }, home: "/h", exists: () => false })).toBe("/custom/agy");
    expect(agyPath({ env: {}, home: "/h", exists: (p) => p === "/h/.local/bin/agy" })).toBe("/h/.local/bin/agy");
    expect(agyPath({ env: { PATH: "/bin:/usr/bin" }, home: "/h", exists: (p) => p === "/usr/bin/agy" })).toBe(
      "/usr/bin/agy",
    );

    const missing = await checkAgyStatus({
      command: "agy",
      exec: async () => ({ ok: false, stdout: "", stderr: "", notFound: true }),
    });
    expect(missing).toMatchObject({ installed: false, signedIn: false });

    const seenCalls: readonly (readonly string[])[] = [];
    const signedIn = await checkAgyStatus({
      command: "/usr/bin/agy",
      exec: async (_cmd, args) => {
        (seenCalls as (readonly string[])[]).push(args);
        return args[0] === "--version"
          ? { ok: true, stdout: "1.5.2", stderr: "", notFound: false }
          : { ok: true, stdout: "Signed in as dev@example.com", stderr: "", notFound: false };
      },
    });
    expect(seenCalls).toEqual([["--version"], ["login", "--status"]]);
    expect(signedIn).toMatchObject({ installed: true, version: "1.5.2", signedIn: true });

    const loggedOut = await checkAgyStatus({
      command: "/usr/bin/agy",
      exec: async (_cmd, args) =>
        args[0] === "--version"
          ? { ok: true, stdout: "1.5.2", stderr: "", notFound: false }
          : { ok: false, stdout: "", stderr: "", notFound: false },
    });
    expect(loggedOut).toMatchObject({
      installed: true,
      version: "1.5.2",
      signedIn: false,
      detail: "Run `agy login` in a terminal to sign in.",
    });

    const cliError = await checkAgyStatus({
      command: "/usr/bin/agy",
      exec: async (_cmd, args) =>
        args[0] === "--version"
          ? { ok: true, stdout: "1.5.2", stderr: "", notFound: false }
          : { ok: false, stdout: "", stderr: "Error: unexpected argument", notFound: false },
    });
    expect(cliError).toMatchObject({
      installed: true,
      version: "1.5.2",
      signedIn: false,
      detail: "Error: unexpected argument",
    });
  });
});
