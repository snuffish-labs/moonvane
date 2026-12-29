import type { StreamChunk, UIMessage } from "@tanstack/ai";
import { describe, expect, it } from "vitest";
import { Transcript } from "../../src/conversation/transcript.js";
import { BASH_FLAG, NOTICE_FLAG, REMOVED_FLAG, STEERED_FLAG } from "../../src/protocol.js";

type Shown = {
  id: string;
  role: string;
  parts: { type: string; content?: string }[];
  metadata?: Record<string, unknown>;
};

const shown = (t: Transcript) => t.snapshot() as Shown[];

const message = (id: string, role: UIMessage["role"], text: string): UIMessage => ({
  id,
  role,
  parts: [{ type: "text", content: text }],
});

describe("Transcript", () => {
  it("shows a pasted image above the text of the user's message", () => {
    const t = new Transcript();
    t.addUser("look", [{ mimeType: "image/png", data: "iVBORw0KGgo=" }]);
    expect(shown(t)[0]?.parts.map((p) => p.type)).toEqual(["image", "text"]);
  });

  it("a message sent into the running turn leaves the tool call still streaming whole", () => {
    const t = new Transcript();
    const chunk = (c: Record<string, unknown>) => t.addChunk({ timestamp: 1, ...c } as unknown as StreamChunk);
    t.addUser("a", [], "u1");
    chunk({ type: "RUN_STARTED", runId: "r", threadId: "t" });
    chunk({ type: "TOOL_CALL_START", toolCallId: "tc1", toolCallName: "Bash", parentMessageId: "m1" });
    chunk({ type: "TOOL_CALL_ARGS", toolCallId: "tc1", delta: '{"command":' });
    t.addSteered("also b", [], "u2");
    chunk({ type: "TOOL_CALL_ARGS", toolCallId: "tc1", delta: '"ls"}' });
    chunk({ type: "TOOL_CALL_END", toolCallId: "tc1" });
    const call = shown(t)
      .flatMap((m) => m.parts)
      .find((p) => p.type === "tool-call");
    expect(call).toMatchObject({ arguments: '{"command":"ls"}' });
    expect(shown(t).map((m) => m.id)).toContain("u2");
  });

  it("keeps notices and bash output in transcript order, flagged for the page", () => {
    const t = new Transcript();
    t.addBashCommand("ls", "u1");
    t.addBashOutput({ command: "ls", output: "a.txt", exitCode: 0, timedOut: false });
    t.addNotice("Stopped.");
    const [cmd, out, notice] = shown(t);
    expect(cmd?.parts[0]?.content).toBe("! ls");
    expect(out?.metadata?.[BASH_FLAG]).toMatchObject({ output: "a.txt", exitCode: 0 });
    expect(notice?.metadata?.[NOTICE_FLAG]).toBe(true);
  });

  it("is without a turn, and without what came of it under a later one", () => {
    const t = new Transcript([
      message("u1", "user", "one"),
      message("u2", "user", "two"),
      message("a2", "assistant", "Started it"),
      { ...message("s2", "user", "And this"), metadata: { [STEERED_FLAG]: true } },
      message("u3", "user", "three"),
      message("a3", "assistant", "It is done"),
      message("a4", "assistant", "It is done"),
      message("u4", "user", "four"),
      message("a5", "assistant", "It is done"),
    ]);
    const turn = t.turnOf("u2");
    expect(turn?.turn.map((m) => m.id)).toEqual(["u2", "a2", "s2"]);
    expect(turn?.next).toBe("u3");
    const left = turn?.without([{ after: ["not shown", "u3", "u1"], calls: [], texts: ["It is done"] }]) ?? [];
    expect(left.map((m) => (m.metadata?.[REMOVED_FLAG] ? "line" : m.id))).toEqual([
      "u1",
      "line",
      "u3",
      "a3",
      "u4",
      "a5",
    ]);
    // It was sent into the turn, and began none.
    expect(t.turnOf("s2")).toBeNull();

    const removed = new Transcript(left);
    expect(removed.hasRemoved()).toBe(true);
    // Claude goes on by itself.
    removed.resumeTurn(1);
    expect(removed.hasRemoved()).toBe(false);
  });

  it("keeps only the latest 500 messages", () => {
    const t = new Transcript();
    for (let i = 0; i < 501; i++) t.addNotice(`n${i}`);
    const all = shown(t);
    expect(all).toHaveLength(500);
    expect(all[0]?.parts[0]?.content).toBe("n1");
  });

  it("rewinds to a user message: what came before it and how many user turns follow", () => {
    const t = new Transcript([
      message("u1", "user", "one"),
      message("a1", "assistant", "first"),
      message("u2", "user", "two"),
      message("u3", "user", "three"),
    ]);
    const rewind = t.rewindTo("u2");
    expect(rewind?.message.id).toBe("u2");
    expect(rewind?.before.map((m) => m.id)).toEqual(["u1", "a1"]);
    expect(rewind?.fromEnd).toBe(1);
    expect(t.rewindTo("a1")).toBeNull();
    expect(t.rewindTo("missing")).toBeNull();
  });

  it("finds the last assistant text for a hand-back, skipping empty replies", () => {
    expect(new Transcript().lastAssistantText()).toBeNull();
    const t = new Transcript([
      message("a1", "assistant", "  the answer  "),
      message("u1", "user", "thanks"),
      message("a2", "assistant", " "),
    ]);
    expect(t.lastAssistantText()).toBe("the answer");
  });
});
