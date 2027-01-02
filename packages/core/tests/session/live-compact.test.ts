import type { SDKMessage, SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { UIMessage } from "@tanstack/ai";
import { afterEach, expect, it, vi } from "vitest";
import { Agent, type QueryFn } from "../../src/agent/agent.js";
import { buildSdkEnv } from "../../src/claude-code/env.js";
import { asClaudeCanUseTool } from "../../src/claude-code/permissions.js";
import { COMPACT_FLAG, type HostMsg, NOTICE_FLAG, STEERED_FLAG, TURN_FLAG, type TurnInfo } from "../../src/protocol.js";
import { SessionHub } from "../../src/session/hub.js";

const open: Agent[] = [];
afterEach(() => {
  for (const agent of open.splice(0)) agent.close();
});

const sdk = (m: object) => m as unknown as SDKMessage;
/** Messages as Agent SDK 0.3.355 sent them for a real compact against a made-up API. */
const says = (text: string, id = text) =>
  sdk({
    type: "assistant",
    parent_tool_use_id: null,
    message: { id, role: "assistant", content: [{ type: "text", text }] },
  });
const done = (result: string, more: object = {}) =>
  sdk({ type: "result", subtype: "success", result, num_turns: 1, is_error: false, ...more });
const runs = sdk({ type: "system", subtype: "status", status: "compacting" });
const ended = (more: object) => sdk({ type: "system", subtype: "status", status: null, ...more });
const failed = (compact_error: string) => ended({ compact_result: "failed", compact_error });
const AT = "2026-12-28T14:44:44.948Z";
const summed = (trigger: "manual" | "auto", uuid: string) => [
  ended({ compact_result: "success" }),
  sdk({
    ...{ type: "system", subtype: "compact_boundary" },
    compact_metadata: { trigger, pre_tokens: 142_000, post_tokens: 18_000 },
  }),
  sdk({
    ...{ type: "user", uuid, isSynthetic: true, parent_tool_use_id: null, timestamp: AT },
    message: {
      role: "user",
      content: `This session is being continued from a previous conversation that ran out of context.\n\nSummary:\n${uuid}`,
    },
  }),
];
const compacted = done("", { num_turns: 0 });

/** A session on a Claude Code that says what `emit` gives it. */
async function session() {
  const waits: ((m: SDKMessage) => void)[] = [];
  const said: SDKMessage[] = [];
  const emit = (...messages: SDKMessage[]) => {
    for (const m of messages) {
      const next = waits.shift();
      if (next) next(m);
      else said.push(m);
    }
  };
  const inputs: SDKUserMessage[] = [];
  const fn: QueryFn = ({ prompt }) => {
    void (async () => {
      for await (const m of prompt) inputs.push(m);
    })();
    async function* stream(): AsyncGenerator<SDKMessage, void> {
      for (;;) yield said.shift() ?? (await new Promise<SDKMessage>((r) => waits.push(r)));
    }
    return Object.assign(stream(), {
      accountInfo: async () => ({ tokenSource: "CLAUDE_CODE_OAUTH_TOKEN", apiProvider: "firstParty" }),
      interrupt: async () => undefined,
      close: () => undefined,
    }) as unknown as ReturnType<QueryFn>;
  };
  const posted: HostMsg[] = [];
  const hub = new SessionHub({
    context: { cwd: "/work", sessionId: null, forkOf: null },
    onHostMsg: (m) => posted.push(m),
  });
  const agent = new Agent(
    {
      ...{ claudePath: "/bin/claude", env: buildSdkEnv({}, { token: "tok" }), cwd: "/work", forkOf: null },
      ...{ trusted: false, readOnly: false },
      ...{ coordinator: false, feature: null, threadId: hub.threadId, canUseTool: asClaudeCanUseTool(hub.cards) },
    },
    {
      onReady: () => undefined,
      onChunk: (c) => hub.onAgentChunk(c),
      onFailed: (e, tries) => hub.onFailed(e, tries),
      onCompact: (c) => hub.onCompact(c),
      onSessionId: (id) => hub.setSessionId(id),
      onAuthFailed: () => undefined,
      onBusy: (busy) => hub.setBusy(busy),
      onExit: () => undefined,
    },
    fn,
  );
  open.push(agent);
  await agent.start();
  hub.attachAgent(agent);
  const tab = { send: vi.fn() };
  hub.connect(tab);
  const send = (text: string, more: object = {}) => hub.handle(tab, { type: "send", text, ...more });
  const chat = (): UIMessage[] => {
    const fresh = { send: vi.fn() };
    hub.connect(fresh);
    hub.disconnect(fresh);
    return fresh.send.mock.calls[0]?.[0].messages;
  };
  const words = () =>
    chat().map((m) => `${m.role}: ${m.parts.map((p) => (p.type === "text" ? p.content : "")).join(" ")}`);
  const turn = (text: string) => {
    const m = chat().find((c) => c.role === "user" && c.parts.some((p) => p.type === "text" && p.content === text));
    return m?.metadata?.[TURN_FLAG] as TurnInfo | undefined;
  };
  const settled = () => new Promise((r) => setTimeout(r, 5));
  /** One turn that is over. */
  const began = async () => {
    send("Why is it off?");
    emit(says("It rounds twice."), done("It rounds twice."));
    await vi.waitFor(() => expect(turn("Why is it off?")?.end).toBe("done"));
  };
  return { hub, tab, posted, inputs, emit, send, chat, words, turn, settled, began };
}
const FIRST = ["user: Why is it off?", "assistant: It rounds twice."];

it("takes your /compact for a compact that runs as it is sent, and puts the summary in its place", async () => {
  const s = await session();
  await s.began();
  const parts = { error: "not read" };
  s.hub.setUsage({ fields: { context: { tokens: 142_000, max: 200_000, percent: 71, autoCompact: null, parts } } });
  s.send("/compact keep the names");
  expect(s.turn("/compact keep the names")?.compacting).toEqual({ asked: true, tokens: 142_000 });

  s.emit(runs, ...summed("manual", "sum-1"));
  await s.settled();
  // Until its turn is over it runs, so the chat never falls back to the turn before it.
  expect(s.turn("/compact keep the names")?.compacting?.asked).toBe(true);
  s.emit(compacted);
  await vi.waitFor(() => expect(s.words()).toEqual([...FIRST, "system: sum-1"]));
  const row = s.chat().at(-1);
  // The id and the facts a session opened again has it with.
  expect(row?.id).toBe("sum-1");
  expect(row?.metadata).toEqual({ [COMPACT_FLAG]: { at: Date.parse(AT), before: 142_000, after: 18_000 } });
});

it("keeps a turn whole that Claude Code compacts in by itself, with the summary before it", async () => {
  const s = await session();
  await s.began();
  s.send("Fix it");
  s.emit(says("Looking.", "m1"), runs);
  await vi.waitFor(() => expect(s.turn("Fix it")?.compacting).toEqual({ asked: false }));
  s.emit(...summed("auto", "sum-1"));
  await vi.waitFor(() => expect(s.words()).toEqual([...FIRST, "system: sum-1", "user: Fix it", "assistant: Looking."]));
  expect(s.turn("Fix it")?.compacting).toBeUndefined();
  // The same one once more, then the next.
  s.emit(...summed("auto", "sum-1"), runs, ...summed("auto", "sum-2"), says("Fixed.", "m2"), done("Fixed."));
  await vi.waitFor(() => expect(s.turn("Fix it")?.end).toBe("done"));
  const whole = ["user: Fix it", "assistant: Looking.", "assistant: Fixed."];
  expect(s.words()).toEqual([...FIRST, "system: sum-1", "system: sum-2", ...whole]);
});

it("shows a compact that a turn of Claude's own begins with", async () => {
  const s = await session();
  await s.began();
  s.emit(runs, ...summed("auto", "sum-1"));
  await vi.waitFor(() => expect(s.words()).toEqual(["system: sum-1", ...FIRST]));
});

it("ends a /compact you stop as a turn you stopped", async () => {
  const s = await session();
  await s.began();
  s.send("/compact");
  s.emit(runs);
  await s.settled();
  s.hub.handle(s.tab, { type: "interrupt" });
  s.emit(failed("API Error: Request was aborted."), says("Compaction canceled."), compacted);
  await vi.waitFor(() => expect(s.turn("/compact")).toMatchObject({ end: "stopped" }));
  expect(s.turn("/compact")).not.toHaveProperty("error");
  expect(s.turn("/compact")).not.toHaveProperty("compacting");
  expect(s.posted.some((m) => m.type === "failed")).toBe(false);
});

it("ends a /compact that fails as a turn that failed, with why", async () => {
  const s = await session();
  await s.began();
  s.send("/compact");
  const why = "Error during compaction: API Error: 400 made-up failure";
  s.emit(runs, failed(why), says(why), done(why, { num_turns: 0 }));
  await vi.waitFor(() => expect(s.turn("/compact")).toMatchObject({ end: "error", error: why }));
  expect(s.posted).toContainEqual({ type: "failed", error: why, tries: 1, gone: false });
  // Its turn says it, so no notice does.
  expect(s.chat().filter((m) => m.metadata?.[NOTICE_FLAG])).toEqual([]);
});

it("says once in a turn that Claude Code couldn't compact by itself, and nothing when you stopped it", async () => {
  const s = await session();
  await s.began();
  s.send("Fix it");
  s.emit(says("Looking.", "m1"), runs, failed("API Error: 400"), runs, failed("API Error: 400"));
  s.emit(says("Fixed.", "m2"), done("Fixed."));
  await vi.waitFor(() => expect(s.turn("Fix it")?.end).toBe("done"));
  const notices = () => s.words().filter((w) => w.startsWith("system: "));
  expect(notices()).toEqual(["system: Claude Code couldn't compact the conversation: API Error: 400"]);

  s.send("And the email?");
  s.emit(runs);
  await s.settled();
  s.hub.handle(s.tab, { type: "interrupt" });
  s.emit(failed("aborted"), sdk({ type: "result", subtype: "error_during_execution", is_error: true, errors: [] }));
  await vi.waitFor(() => expect(s.turn("And the email?")?.end).toBe("stopped"));
  expect(notices()).toHaveLength(1);
});

it("says nothing when a hook kept Claude Code from compacting by itself, as a handoff does", async () => {
  const s = await session();
  s.send("Fix it");
  s.emit(runs, ended({}));
  s.emit(says("Fixed."), done("Fixed."));
  await vi.waitFor(() => expect(s.turn("Fix it")?.end).toBe("done"));
  expect(s.words()).toEqual(["user: Fix it", "assistant: Fixed."]);
});

it("begins a turn with a message sent while your /compact ran", async () => {
  const s = await session();
  await s.began();
  s.send("/compact");
  s.emit(runs);
  await s.settled();
  s.send("Fix it", { now: true });
  const [ask, next] = [1, 2].map((i) => s.inputs[i]?.uuid);
  s.emit(...summed("manual", "sum-1"), done("", { num_turns: 0, user_message_uuids: [ask] }));
  s.emit(says("Fixed."), done("Fixed.", { user_message_uuids: [next] }));
  await vi.waitFor(() => expect(s.turn("Fix it")?.end).toBe("done"));
  expect(s.words()).toEqual([...FIRST, "system: sum-1", "user: Fix it", "assistant: Fixed."]);
  expect(s.chat()[3]?.metadata).not.toHaveProperty(STEERED_FLAG);
});

it("puts the summary in place of a /compact sent into the turn before it", async () => {
  const s = await session();
  s.send("Fix it");
  await s.settled();
  s.send("/compact", { now: true });
  s.emit(says("Fixed."), done("Fixed."), runs, ...summed("manual", "sum-1"), compacted);
  await vi.waitFor(() => expect(s.words()).toContain("system: sum-1"));
  expect(s.words().indexOf("system: sum-1")).toBeGreaterThan(s.words().indexOf("user: Fix it"));
  expect(s.words()).not.toContain("user: /compact");
});

it("shows nothing of a subagent's hand-back, only what Claude makes of it", async () => {
  const s = await session();
  await s.began();
  const content = '<agent-message from="a1b2">\n[Subagent hand-back] Its final report.\n</agent-message>';
  const handBack = { type: "user", uuid: "h1", isSynthetic: true, parent_tool_use_id: null };
  s.emit(sdk({ ...handBack, message: { role: "user", content } }), says("Both are back."), done("Both are back."));
  await vi.waitFor(() =>
    expect(s.words()).toEqual([FIRST[0], "assistant: It rounds twice.", "assistant: Both are back."]),
  );
});
