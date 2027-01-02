import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EventType, type StreamChunk } from "@tanstack/ai";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { STOPPED_CODE } from "../../src/agent/agui.js";
import { toClaudeMcpServer } from "../../src/claude-code/feature.js";
import type { Noted } from "../../src/protocol.js";
import { CHECKLIST_TOOL, CHOICE_TOOL } from "../../src/protocol.js";
import { CHECKLIST_SERVER, checklistToolGroup, checklistTools } from "../../src/session/checklist.js";
import { keepChecklist, readChecklist } from "../../src/session/checklist-store.js";
import {
  MOONVANE_AUTO_ALLOWED_TOOLS,
  type SessionAgentLike,
  SessionHub,
  type SessionServerMsg,
} from "../../src/session/hub.js";

/** A hub with a turn that runs, and the ids of the messages sent to its agent. */
function running() {
  const kept: (readonly Noted[])[] = [];
  const files = new Map<string, readonly Noted[]>();
  const hub = new SessionHub({
    context: { cwd: "/tmp/project", sessionId: "s-1", forkOf: null },
    onChecklist: (id, noted) => {
      kept.push(noted);
      files.set(id, noted);
    },
  });
  const sent: SessionServerMsg[] = [];
  const tab = { send: (m: SessionServerMsg) => void sent.push(m) };
  hub.connect(tab);
  const ids = new Map<string, string>();
  const keep = (text: string, id = "") => void ids.set(text, id);
  const agent = {
    sessionId: "s-1",
    send: (text, _run, _images, id) => keep(text, id),
    steer: async (text, _images, id) => keep(text, id),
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
    keptOf: (id: string) => files.get(id),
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

  it("stands under a queued message once its turn begins", async () => {
    const s = running();
    s.hub.submit("next");
    await s.choose("Round once");
    s.chunk(EventType.RUN_FINISHED);
    await s.list("Fix", "doing");
    expect(s.hub.checklist.current().map((n) => n.message)).toEqual([s.idOf("first"), s.idOf("next")]);
  });

  it("stands under a message sent too late for its turn, so a rewind to it takes the list back", async () => {
    const s = running();
    await s.list("Read", "done");
    s.send("also this");
    s.chunk(EventType.RUN_FINISHED);
    s.chunk(EventType.RUN_STARTED);
    await s.list("Fix", "doing");
    const late = String(s.idOf("also this"));
    expect(s.hub.checklist.current().map((n) => n.message)).toEqual([s.idOf("first"), late]);
    expect(s.hub.checklist.before(new Set([late]))).toMatchObject([{ items: [{ text: "Read" }] }]);
  });

  it("starts over when the conversation does, and leaves the file of the one before as it was", async () => {
    const s = running();
    await s.list("Read", "doing");
    s.hub.setSessionId("s-1");
    expect(s.hub.checklist.current()).toHaveLength(1);
    s.hub.setSessionId("s-2");
    expect(s.hub.checklist.current()).toEqual([]);
    expect(s.sent.findLast((m) => m.type === "checklist")).toEqual({ type: "checklist", checklist: [] });
    expect(s.keptOf("s-1")).toMatchObject([{ items: [{ text: "Read" }] }]);
    await s.list("Fix", "doing");
    expect(s.keptOf("s-2")).toMatchObject([{ message: s.idOf("first"), items: [{ text: "Fix" }] }]);
  });

  it("has nothing under way in one that was cut off while an item was", () => {
    const s = running();
    s.hub.reopenChecklist([{ message: "m", items: [{ text: "Read", status: "doing" }], choices: [] }]);
    expect(s.hub.checklist.current()[0]?.items).toEqual([{ text: "Read", status: "waiting" }]);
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

describe("the checklist's file", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const ownHome = () => {
    const home = mkdtempSync(join(tmpdir(), "moonvane-checklist-"));
    vi.stubEnv("HOME", home);
    vi.stubEnv("USERPROFILE", home);
    onTestFinished(() => {
      vi.unstubAllEnvs();
      rmSync(home, { recursive: true, force: true });
    });
    return home;
  };

  it("has nothing under way when it is read after the session was cut off", () => {
    ownHome();
    const choices = [{ choice: "Round once", over: "each row", why: "it adds up" }];
    keepChecklist(id, [{ message: "m", items: [{ text: "Read", status: "doing" }], choices }]);
    expect(readChecklist(id)).toEqual([{ message: "m", items: [{ text: "Read", status: "waiting" }], choices }]);
  });

  it("is refused when it holds something else", () => {
    const folder = join(ownHome(), ".moonvane", "checklists");
    mkdirSync(folder, { recursive: true });
    const wrong = [
      {},
      [{ choices: [] }],
      [{ message: "m", items: [{ text: "Read", status: "begun" }], choices: [] }],
      [{ message: "m", choices: [{ choice: "Round once" }] }],
    ];
    for (const held of wrong) {
      writeFileSync(join(folder, `${id}.json`), JSON.stringify(held));
      expect(() => readChecklist(id)).toThrow("isn't a checklist");
    }
  });
});

describe("the checklist's tools", () => {
  it("need no approval, and stand in Claude's view, not behind tool search", async () => {
    expect(MOONVANE_AUTO_ALLOWED_TOOLS).toContain(CHECKLIST_TOOL);
    expect(MOONVANE_AUTO_ALLOWED_TOOLS).toContain(CHOICE_TOOL);
    const server = toClaudeMcpServer(
      checklistToolGroup({ list: () => undefined, chose: () => undefined }, () => ({ kind: "main" })),
    );
    type Tools = { result: { tools: { name: string; _meta?: Record<string, unknown> }[] } };
    const listed = new Promise<Tools>((resolve) => {
      const transport = {
        onmessage: undefined as ((message: object) => void) | undefined,
        start: async () => undefined,
        close: async () => undefined,
        send: async (message: object) => resolve(message as Tools),
      };
      void server.instance
        .connect(transport)
        .then(() => transport.onmessage?.({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }));
    });
    const { tools } = (await listed).result;
    expect(tools.map((t) => [`mcp__${CHECKLIST_SERVER}__${t.name}`, t._meta?.["anthropic/alwaysLoad"]])).toEqual([
      [CHECKLIST_TOOL, true],
      [CHOICE_TOOL, true],
    ]);
  });
});
