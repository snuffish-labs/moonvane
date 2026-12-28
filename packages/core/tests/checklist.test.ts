import { EventType, type StreamChunk } from "@tanstack/ai";
import { describe, expect, it } from "vitest";
import { STOPPED_CODE } from "../src/agui.js";
import type { Noted } from "../src/protocol.js";
import { checklistTools } from "../src/session/checklist.js";
import { type SessionAgentLike, SessionHub, type SessionServerMsg } from "../src/session/hub.js";

/** A hub with a turn that runs, and the ids of the messages sent to its agent. */
function running() {
  const kept: (readonly Noted[])[] = [];
  const hub = new SessionHub({
    context: { cwd: "/tmp/project", sessionId: "s-1", forkOf: null },
    onChecklist: (_id, noted) => kept.push(noted),
  });
  const sent: SessionServerMsg[] = [];
  const tab = { send: (m: SessionServerMsg) => void sent.push(m) };
  hub.connect(tab);
  const ids = new Map<string, string>();
  const keep = (text: string, id = "") => void ids.set(text, id);
  const agent = {
    sessionId: "s-1",
    send: (text, _run, _images, id) => keep(text, id),
    steer: (text, _images, id) => keep(text, id),
    interrupt: async () => undefined,
    close: () => undefined,
  } satisfies Partial<SessionAgentLike>;
  hub.attachAgent(agent as unknown as SessionAgentLike);
  const send = (text: string) => hub.handle(tab, { type: "send", text });
  const chunk = (type: EventType, more = {}) =>
    hub.onAgentChunk({ type, toolCallId: "c1", toolCallName: "Bash", content: "", ...more } as unknown as StreamChunk);
  const [list, choice] = checklistTools(hub.checklist, (id) => hub.askerFor(id));
  send("first");
  return {
    ...{ hub, sent, kept, send, chunk },
    idOf: (text: string) => ids.get(text),
    list: (text: string, status: "waiting" | "doing" | "done", call = "t1") =>
      list.handler({ items: [{ text, status }] }, { toolUseId: call }),
    choose: (made: string, call = "t1") => choice.handler({ choice: made, over: "b", why: "c" }, { toolUseId: call }),
  };
}

describe("the checklist of a running session", () => {
  it("stands under the last message Claude read, with the last list it gave and each choice", async () => {
    const s = running();
    await s.list("Read", "doing");
    await s.choose("Round once");
    s.chunk(EventType.TOOL_CALL_START);
    s.send("also this");
    // Claude reads it once the call under way has its result.
    await s.list("Read", "done");
    s.chunk(EventType.TOOL_CALL_RESULT);
    await s.choose("Keep old receipts");
    const all = [
      { message: s.idOf("first"), items: [{ text: "Read", status: "done" }], choices: [{ choice: "Round once" }] },
      { message: s.idOf("also this"), choices: [{ choice: "Keep old receipts" }] },
    ];
    expect(s.hub.checklist.current()).toMatchObject(all);
    expect(s.sent.findLast((m) => m.type === "checklist")).toMatchObject({ checklist: all });
    expect(s.kept.at(-1)).toMatchObject(all);

    // A window that opens later has it from the start.
    const later: SessionServerMsg[] = [];
    s.hub.connect({ send: (m) => void later.push(m) });
    expect(later[0]).toMatchObject({ type: "hello", checklist: all });
  });

  it("has nothing under way once the turn is over, however it ended", async () => {
    const ends = [
      (s: ReturnType<typeof running>) => s.chunk(EventType.RUN_FINISHED),
      (s: ReturnType<typeof running>) => s.chunk(EventType.RUN_ERROR, { code: STOPPED_CODE, message: "" }),
      (s: ReturnType<typeof running>) => s.hub.onAgentExit(new Error("killed")),
    ];
    for (const end of ends) {
      const s = running();
      await s.list("Read", "doing");
      expect(s.hub.checklist.current()[0]?.items).toEqual([{ text: "Read", status: "doing" }]);
      end(s);
      expect(s.kept.at(-1)?.[0]?.items).toEqual([{ text: "Read", status: "waiting" }]);
      expect(s.sent.findLast((m) => m.type === "checklist")).toMatchObject({
        checklist: [{ items: [{ status: "waiting" }] }],
      });
    }
  });

  it("is the main agent's alone: a subagent's call is refused and changes nothing", async () => {
    const s = running();
    await s.list("Read", "doing");
    const before = s.hub.checklist.current();
    s.hub.recordSubagentCall("t2", "task-1");
    expect(await s.list("Mine", "doing", "t2")).toMatchObject({ isError: true });
    expect(await s.choose("Mine", "t2")).toMatchObject({ isError: true });
    expect(s.hub.checklist.current()).toBe(before);
  });
});
