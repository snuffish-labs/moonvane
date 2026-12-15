import type { HostMsg } from "@kladler/core/protocol";
import { describe, expect, it, vi } from "vitest";
import { connectHostPort, type HostPort } from "../../src/server/host-port.js";
import { Hub } from "../../src/server/session/hub.js";
import { SessionFiles } from "../../src/server/session/session-files.js";
import { tempDir } from "./helpers.js";

/** The utilityProcess's parent port, driven by hand. */
function port() {
  const sent: HostMsg[] = [];
  let listener: ((e: { data: unknown }) => void) | undefined;
  const p: HostPort = {
    postMessage: (msg) => void sent.push(msg),
    on: (_event, fn) => {
      listener = fn;
    },
  };
  return { p, sent, fromMain: (data: unknown) => listener?.({ data }) };
}

function hub() {
  return new Hub({ files: new SessionFiles(tempDir(), "s1"), context: { cwd: "/repo", forkOf: null, sessionId: null }, screenUrl: (id) => id, graceMs: 30 });
}

const ask = (h: Hub) =>
  h.cards.canUseTool(
    "AskUserQuestion",
    { questions: [{ question: "Which layout?", header: "Layout", multiSelect: false, options: [{ label: "Rail left", description: "" }, { label: "Rail right", description: "" }] }] },
    { signal: new AbortController().signal, toolUseID: "t", requestId: "r" },
  );

describe("server/host-port.ts connectHostPort", () => {
  it("tells main the open cards, then each card that opens and closes, and nothing else", async () => {
    const h = hub();
    const { p, sent, fromMain } = port();
    connectHostPort(h, p);
    expect(sent).toEqual([{ type: "cards", cards: [] }]);
    const result = ask(h);
    await expect.poll(() => sent.length).toBe(2);
    const opened = sent[1];
    expect(opened).toMatchObject({ type: "card", card: { kind: "question" } });
    const id = opened?.type === "card" ? opened.card.id : "";
    h.notice("hello");
    fromMain({ type: "answer", id, answer: { answers: { "Which layout?": "Rail right" } } });
    expect(await result).toMatchObject({ behavior: "allow", updatedInput: { answers: { "Which layout?": "Rail right" } } });
    expect(sent.slice(2)).toEqual([{ type: "card-closed", id }]);
  });

  it("keeps a card open while main is the only one connected (window hidden or closed)", async () => {
    const h = hub();
    const tab = { send: () => {} };
    h.connect(tab);
    connectHostPort(h, port().p);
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
    connectHostPort(h, p);
    fromMain({ type: "send", text: "hi" });
    fromMain("answer");
    expect(handle).not.toHaveBeenCalled();
    expect(err).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });
});
