import type { HostMsg } from "@kladler/core/protocol";
import { describe, expect, it, vi } from "vitest";
import { connectHostPort, type HostPort, rememberedTrustOf, type TabPort } from "../../src/server/host-port.js";
import { Hub } from "../../src/server/session/hub.js";
import { SessionFiles } from "../../src/server/session/session-files.js";
import { CAPS } from "../../src/shared/protocol.js";
import { tempDir } from "./helpers.js";

/** The utilityProcess's parent port, driven by hand. */
function port() {
  const sent: HostMsg[] = [];
  let listener: ((e: { data: unknown; ports?: TabPort[] }) => void) | undefined;
  const p: HostPort = {
    postMessage: (msg) => void sent.push(msg),
    on: (_event, fn) => {
      listener = fn;
    },
  };
  return { p, sent, fromMain: (data: unknown, ports?: TabPort[]) => listener?.(ports ? { data, ports } : { data }) };
}

/** The session's end of a port main hands it for the window (Electron's MessagePortMain), driven by hand. */
function tabPort() {
  const sent: unknown[] = [];
  const on: { message?: (e: { data: unknown }) => void; close?: () => void } = {};
  const p: TabPort = {
    postMessage: (text) => void sent.push(JSON.parse(text)),
    on: (event: "message" | "close", fn: never) => {
      on[event] = fn;
    },
    start: () => {},
  };
  return { p, sent, fromWindow: (data: unknown) => on.message?.({ data }), close: () => on.close?.() };
}

function hub() {
  return new Hub({
    files: new SessionFiles(tempDir(), "s1"),
    context: { cwd: "/repo", forkOf: null, sessionId: null },
    screenUrl: (id) => id,
    graceMs: 30,
  });
}

const ask = (h: Hub) =>
  h.cards.canUseTool(
    "AskUserQuestion",
    {
      questions: [
        {
          question: "Which layout?",
          header: "Layout",
          multiSelect: false,
          options: [
            { label: "Rail left", description: "" },
            { label: "Rail right", description: "" },
          ],
        },
      ],
    },
    { signal: new AbortController().signal, toolUseID: "t", requestId: "r" },
  );

describe("server/host-port.ts connectHostPort", () => {
  it("tells main the open cards, then each card that opens and closes, and nothing else", async () => {
    const h = hub();
    const { p, sent, fromMain } = port();
    connectHostPort(h, p, () => {});
    // The open cards, then ready: main opens the window once the session takes its tabs.
    expect(sent).toEqual([{ type: "cards", cards: [] }, { type: "screens", screens: [] }, { type: "ready" }]);
    const result = ask(h);
    await expect.poll(() => sent.length).toBe(4);
    const opened = sent[3];
    expect(opened).toMatchObject({ type: "card", card: { kind: "question" } });
    const id = opened?.type === "card" ? opened.card.id : "";
    h.notice("hello");
    fromMain({ type: "answer", id, answer: { answers: { "Which layout?": "Rail right" } } });
    expect(await result).toMatchObject({
      behavior: "allow",
      updatedInput: { answers: { "Which layout?": "Rail right" } },
    });
    // With the answer the session took, so main can keep it in Needs you's Earlier list.
    expect(sent.slice(4)).toEqual([
      { type: "card-closed", id, outcome: { answer: { answers: { "Which layout?": "Rail right" } } } },
    ]);
  });

  it("tells main the screens that wait for the user: the set on connect, then each that opens and closes", async () => {
    const h = hub();
    void h.screens.show("first.html", "<p>one</p>");
    const { p, sent } = port();
    connectHostPort(h, p, () => {});
    expect(sent[1]).toMatchObject({
      type: "screens",
      screens: [{ file: "first.html", asker: "Main", confidence: null }],
    });
    void h.screens.show("pick.html", '<div data-choice="a" data-confidence="low">two</div>', undefined, {
      asker: { kind: "subagent", id: "a1", label: "Explore payments" },
    });
    const opened = sent.at(-1);
    expect(opened).toMatchObject({
      type: "screen",
      screen: { file: "pick.html", asker: "Subagent · Explore payments", confidence: "low" },
    });
    expect(opened?.type === "screen" && typeof opened.screen.openedAt).toBe("number");
    const id = opened?.type === "screen" ? opened.screen.id : "";
    h.screens.cancel("subagent-ended", { only: (a) => a.kind === "subagent" });
    expect(sent.at(-1)).toEqual({ type: "screen-closed", id, outcome: { status: "cancelled", choices: [] } });
  });

  it("hears from main when the session runs a plan's phase", () => {
    const h = hub();
    const { p, fromMain } = port();
    let plan = 0;
    connectHostPort(h, p, () => plan++);
    fromMain({ type: "plan" });
    expect(plan).toBe(1);
  });

  it("tells main the Claude Code session it runs once that has an id, so main can resume it after a crash", () => {
    const h = hub();
    const { p, sent } = port();
    connectHostPort(h, p, () => {});
    h.setContext({ returnTo: "cli" });
    h.setContext({ sessionId: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    expect(sent.slice(3)).toEqual([{ type: "session", id: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b" }]);
  });

  it("tells main when a turn starts and when it ends", () => {
    const h = hub();
    const { p, sent } = port();
    connectHostPort(h, p, () => {});
    const before = sent.length;
    h.setBusy(true);
    h.setBusy(false);
    expect(sent.slice(before)).toEqual([{ type: "turn" }, { type: "idle" }]);
  });

  it("tells main what each turn spent, once, and a new agent's spend from nothing", () => {
    const h = hub();
    const { p, sent } = port();
    connectHostPort(h, p, () => {});
    const before = sent.length;
    h.updateUsage({ fields: { costUsd: 0.25 } });
    h.updateUsage({ fields: { model: "opus" } });
    h.updateUsage({ fields: { costUsd: 0.75 } });
    // A switch starts a new agent, whose cost counts from zero.
    h.updateUsage({ fields: { costUsd: 0.1 } });
    expect(sent.slice(before)).toEqual([
      { type: "spent", usd: 0.25 },
      { type: "spent", usd: 0.5 },
      { type: "spent", usd: 0.1 },
    ]);
  });

  it("keeps a card open while main is the only one connected (window hidden or closed)", async () => {
    const h = hub();
    const tab = { send: () => {} };
    h.connect(tab);
    connectHostPort(h, port().p, () => {});
    let settled = false;
    void ask(h).then(() => {
      settled = true;
    });
    h.disconnect(tab);
    await new Promise((r) => setTimeout(r, 120));
    expect(settled).toBe(false);
  });

  it("ignores a message from main that is not an answer, and says so", () => {
    const h = hub();
    const { p, fromMain } = port();
    const handle = vi.spyOn(h, "handle");
    const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    connectHostPort(h, p, () => {});
    fromMain({ type: "send", text: "hi" });
    fromMain("answer");
    expect(handle).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });

  it("makes a port that comes with a tab message a tab of the session: the Hub's messages as JSON both ways", async () => {
    const h = hub();
    const main = port();
    connectHostPort(h, main.p, () => {});
    const tab = tabPort();
    main.fromMain({ type: "tab" }, [tab.p]);
    expect(tab.sent[0]).toMatchObject({ type: "hello" });
    const result = ask(h);
    await expect.poll(() => tab.sent.some((m) => (m as { type: string }).type === "card")).toBe(true);
    const card = tab.sent.find((m) => (m as { type: string }).type === "card") as { card: { id: string } };
    tab.fromWindow(
      JSON.stringify({ type: "answer", id: card.card.id, answer: { answers: { "Which layout?": "Rail left" } } }),
    );
    expect(await result).toMatchObject({
      behavior: "allow",
      updatedInput: { answers: { "Which layout?": "Rail left" } },
    });
  });

  it("drops the tab when the window's end of its port closes", () => {
    const h = hub();
    const disconnect = vi.spyOn(h, "disconnect");
    const main = port();
    connectHostPort(h, main.p, () => {});
    const tab = tabPort();
    main.fromMain({ type: "tab" }, [tab.p]);
    expect(disconnect).not.toHaveBeenCalled();
    tab.close();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it("ignores text from the window that is not JSON, and says so", () => {
    const h = hub();
    const main = port();
    connectHostPort(h, main.p, () => {});
    const tab = tabPort();
    main.fromMain({ type: "tab" }, [tab.p]);
    const handle = vi.spyOn(h, "handle");
    const err = vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    tab.fromWindow("{not json");
    expect(handle).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalledTimes(1);
    err.mockRestore();
  });

  it("refuses a message over the cap unread, and an oversize field with the Hub's own error", () => {
    const h = hub();
    const main = port();
    connectHostPort(h, main.p, () => {});
    const tab = tabPort();
    main.fromMain({ type: "tab" }, [tab.p]);
    const handle = vi.spyOn(h, "handle");
    tab.fromWindow("x".repeat(CAPS.tabMessage + 1));
    expect(handle).not.toHaveBeenCalled();
    expect(tab.sent.at(-1)).toMatchObject({ type: "error", message: expect.stringContaining("was refused") });
    tab.fromWindow(JSON.stringify({ type: "send", text: "x".repeat(CAPS.message + 1) }));
    expect(tab.sent.at(-1)).toMatchObject({ type: "error", message: expect.stringContaining("longer than") });
  });
});

describe("server/host-port.ts rememberedTrustOf", () => {
  it("reads the folders Klådler's main process passes, none when it passes nothing, and refuses anything else", () => {
    expect(rememberedTrustOf(undefined)).toEqual(new Map());
    expect(rememberedTrustOf('{"/work/a":"abc"}')).toEqual(new Map([["/work/a", "abc"]]));
    expect(() => rememberedTrustOf("[]")).toThrow("is not an object");
    expect(() => rememberedTrustOf('{"/work/a":1}')).toThrow("isn't text");
  });
});
