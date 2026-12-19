import { describe, expect, it } from "vitest";
import type { ClientMsg } from "../../../src/shared/protocol";
import { ChatConnection } from "../../../src/web/state/chat-connection";

describe("ChatConnection", () => {
  it("replaces optimistic user message on MESSAGES_SNAPSHOT and reuses trailing empty assistant message", () => {
    const sent: ClientMsg[] = [];
    const conn = new ChatConnection((m) => sent.push(m));
    conn.send("build it");
    expect(sent).toHaveLength(1);
    expect(conn.getSnapshot().messages).toMatchObject([
      { role: "user", parts: [{ type: "text", content: "build it" }] },
    ]);

    // Server Transcript.addUser() appends the authoritative user message + prepareAssistantMessage() empty turn.
    conn.push({
      type: "MESSAGES_SNAPSHOT",
      messages: [
        { id: "srv-u1", role: "user", parts: [{ type: "text", content: "build it" }] },
        { id: "srv-a1", role: "assistant", parts: [] },
      ],
    });
    expect(conn.getSnapshot().messages).toHaveLength(2);

    conn.push({ type: "TEXT_MESSAGE_START", messageId: "m1", role: "assistant" });
    conn.push({ type: "TEXT_MESSAGE_CONTENT", messageId: "m1", delta: "Done." });
    conn.push({ type: "TEXT_MESSAGE_END", messageId: "m1" });
    expect(conn.getSnapshot().messages).toEqual([
      { id: "srv-u1", role: "user", parts: [{ type: "text", content: "build it" }] },
      { id: "srv-a1", role: "assistant", parts: [{ type: "text", content: "Done." }] },
    ]);
  });

  it("streams reasoning, text, and tool call lifecycle while keeping earlier message identities intact", () => {
    const conn = new ChatConnection(() => {});
    const doneTurn = { id: "a0", role: "assistant", parts: [{ type: "text", content: "Earlier" }] };
    conn.push({ type: "MESSAGES_SNAPSHOT", messages: [doneTurn] });
    const firstSnapRef = conn.getSnapshot().messages[0];

    conn.push({ type: "RUN_STARTED", runId: "r1", threadId: "t1" });
    conn.push({ type: "REASONING_MESSAGE_START", messageId: "r1" });
    conn.push({ type: "REASONING_MESSAGE_CONTENT", delta: "Think" });
    conn.push({ type: "REASONING_MESSAGE_CONTENT", delta: "ing" });
    conn.push({ type: "REASONING_MESSAGE_END" });

    conn.push({ type: "TOOL_CALL_START", toolCallId: "tc1", toolCallName: "Bash" });
    conn.push({ type: "TOOL_CALL_ARGS", toolCallId: "tc1", delta: '{"command":' });
    conn.push({ type: "TOOL_CALL_ARGS", toolCallId: "tc1", delta: '"ls"}' });
    conn.push({ type: "TOOL_CALL_END", toolCallId: "tc1", input: { command: "ls" } });
    conn.push({ type: "TOOL_CALL_RESULT", toolCallId: "tc1", content: "file.txt", state: "output-error" });

    conn.push({ type: "TEXT_MESSAGE_START", messageId: "m2", role: "assistant" });
    conn.push({ type: "TEXT_MESSAGE_CONTENT", messageId: "m2", delta: "See " });
    conn.push({ type: "TEXT_MESSAGE_CONTENT", messageId: "m2", delta: "output." });
    conn.push({ type: "TEXT_MESSAGE_END", messageId: "m2" });
    conn.push({ type: "RUN_FINISHED", runId: "r1", threadId: "t1" });

    const msgs = conn.getSnapshot().messages;
    expect(msgs[0]).toBe(firstSnapRef);
    expect(msgs[1]?.parts).toEqual([
      { type: "thinking", content: "Thinking" },
      {
        type: "tool-call",
        id: "tc1",
        name: "Bash",
        arguments: '{"command":"ls"}',
        input: { command: "ls" },
        state: "input-complete",
      },
      { type: "tool-result", toolCallId: "tc1", content: "file.txt", state: "error" },
      { type: "text", content: "See output." },
    ]);
  });

  it("queues mid-turn sends and flushes them in order on RUN_FINISHED and RUN_ERROR", () => {
    const sent: ClientMsg[] = [];
    const conn = new ChatConnection((m) => sent.push(m));

    conn.send("first");
    conn.send("second");
    conn.send("third");
    expect(sent.map((m) => (m.type === "send" ? m.text : ""))).toEqual(["first"]);
    expect(conn.getSnapshot().queue.map((q) => q.text)).toEqual(["second", "third"]);

    conn.push({ type: "RUN_FINISHED", runId: "r1" });
    expect(sent.map((m) => (m.type === "send" ? m.text : ""))).toEqual(["first", "second"]);
    expect(conn.getSnapshot().queue.map((q) => q.text)).toEqual(["third"]);

    conn.push({ type: "RUN_ERROR", runId: "r2", message: "stopped" });
    expect(sent.map((m) => (m.type === "send" ? m.text : ""))).toEqual(["first", "second", "third"]);
    expect(conn.getSnapshot().queue).toEqual([]);
  });
});
