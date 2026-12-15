import type { UIMessage } from "@tanstack/ai";
import { describe, expect, it } from "vitest";
import { BASH_FLAG, NOTICE_FLAG } from "../src/protocol.js";
import { Transcript } from "../src/transcript.js";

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
