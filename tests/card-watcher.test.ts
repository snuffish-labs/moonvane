import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Card, HostMsg, MainMsg } from "@kladler/core/protocol";
import { describe, expect, it } from "vitest";
import { type Ask, answerMsgOf, type CardPort, CardWatcher, type Closing } from "../src/card-watcher.js";
import { answerFor } from "../src/cards.js";

/** vc's source in this workspace (or the copy VC_HOME names): the integration tests run its real Hub. */
const VC_HOME = process.env.VC_HOME
  ? resolve(process.env.VC_HOME)
  : resolve(import.meta.dirname, "..", "packages", "vc");
const vcModule = (path: string) => import(pathToFileURL(join(VC_HOME, path)).href);

/** A session's utilityProcess, driven by hand. */
class FakePort implements CardPort {
  sent: MainMsg[] = [];
  private handlers: Record<string, ((d?: unknown) => void)[]> = {};
  postMessage(msg: MainMsg) {
    this.sent.push(msg);
  }
  on(event: string, fn: (d?: unknown) => void) {
    (this.handlers[event] ??= []).push(fn);
  }
  emit(event: string, d?: unknown) {
    for (const fn of this.handlers[event] ?? []) fn(d);
  }
  host(msg: HostMsg | unknown) {
    this.emit("message", msg);
  }
}

const card = (id: string): Card => ({ id, kind: "approval", tool: "Bash", detail: "ls", rule: null });

function watch(port: CardPort) {
  const log: string[] = [];
  const bad: unknown[] = [];
  const w = new CardWatcher(
    port,
    { opened: (c) => log.push(`+${c.id}`), closed: (id) => log.push(`-${id}`), count: (n) => log.push(`#${n}`) },
    (d) => bad.push(d),
  );
  return { w, log, bad };
}

describe("answerMsgOf: an answer from the window, checked where it enters main", () => {
  it("takes an answer's shape and drops anything else", () => {
    const answer = { type: "answer", id: "a", answer: { decision: "allow" } };
    expect(answerMsgOf({ ...answer, extra: 1 })).toEqual(answer);
    for (const bad of [null, "x", { ...answer, type: "send" }, { ...answer, id: 1 }, { ...answer, answer: null }]) {
      expect(answerMsgOf(bad)).toBeNull();
    }
  });
});

describe("card-watcher.ts with a fake port", () => {
  it("follows the card list, card and card-closed, drops cards a later list lacks, and reports bad messages", () => {
    const p = new FakePort();
    const { w, log, bad } = watch(p);
    p.host({ type: "cards", cards: [card("a")] });
    p.host({ type: "card", card: card("b") });
    p.host({ type: "card", card: card("b") });
    p.host({ type: "card-closed", id: "a" });
    p.host({ type: "cards", cards: [card("c")] });
    // The session listening, which Claude Code session it runs, its turns, spend and phase_done are main's business, not a card's.
    p.host({ type: "ready" });
    p.host({ type: "session", id: "0b4c3f9e-1d2a-4e5f-8a6b-7c8d9e0f1a2b" });
    p.host({ type: "turn" });
    p.host({ type: "idle" });
    p.host({ type: "spent", usd: 0.5 });
    p.host({ type: "phase-done" });
    p.host("not a message");
    p.host({ type: "spent", usd: "lots" });
    p.host({ type: "card" });
    expect(log).toEqual(["+a", "#1", "+b", "#2", "-a", "#1", "-b", "#0", "+c", "#1"]);
    expect(bad).toEqual(["not a message", { type: "spent", usd: "lots" }, { type: "card" }]);
    expect(w.cards.map((c) => c.id)).toEqual(["c"]);
  });

  it("follows the waiting screens beside the cards: a list, one opening, one closing, and drops a bad one", () => {
    const p = new FakePort();
    const { w, log, bad } = watch(p);
    const screen = (id: string) => ({ id, file: `${id}.html`, asker: "Main", confidence: "low", openedAt: 1 });
    p.host({ type: "screens", screens: [screen("s1")] });
    p.host({ type: "screen", screen: screen("s2") });
    // An update in place comes again: the first stays.
    p.host({ type: "screen", screen: { ...screen("s2"), file: "renamed.html" } });
    p.host({ type: "screen-closed", id: "s1" });
    p.host({ type: "screen", screen: { ...screen("s3"), confidence: "sure" } });
    p.host({ type: "screens", screens: [] });
    expect(log).toEqual(["+s1", "+s2", "-s1", "-s2"]);
    expect(bad).toEqual([{ type: "screen", screen: { ...screen("s3"), confidence: "sure" } }]);
    // A screen is answered on the screen, so the watcher holds it apart from the cards it can answer.
    expect(w.cards).toEqual([]);
  });

  it("passes on how each card and screen closed, and a closing it can't read as one with no outcome", () => {
    const p = new FakePort();
    const how: unknown[] = [];
    new CardWatcher(p, { opened: () => {}, closed: (id, h) => how.push([id, h]) }, () => {});
    const screen = (id: string) => ({ id, file: `${id}.html`, asker: "Main", confidence: null, openedAt: 1 });
    p.host({ type: "cards", cards: [card("a"), card("b"), card("c")] });
    p.host({ type: "screens", screens: [screen("s1"), screen("s2")] });
    p.host({ type: "card-closed", id: "a", outcome: { answer: { decision: "deny", note: "no" } } });
    p.host({ type: "card-closed", id: "b", outcome: { cancelled: "The request was interrupted." } });
    p.host({ type: "card-closed", id: "c", outcome: "answered" });
    p.host({ type: "screen-closed", id: "s1", outcome: { status: "sent", choices: ["Rail left"] } });
    p.host({ type: "screen-closed", id: "s2", outcome: { status: "lost", choices: [] } });
    // A list that no longer has a card says nothing of how it left; the process ending says its session ended.
    p.host({ type: "cards", cards: [card("d"), card("e")] });
    p.host({ type: "cards", cards: [card("e")] });
    p.emit("exit");
    expect(how).toEqual([
      ["a", { answer: { decision: "deny", note: "no" } }],
      ["b", { cancelled: "The request was interrupted." }],
      ["c", undefined],
      ["s1", { status: "sent", choices: ["Rail left"] }],
      ["s2", undefined],
      ["d", undefined],
      ["e", "ended"],
    ]);
  });

  it("sends an answer only for an open card; the process exiting closes every card", () => {
    const p = new FakePort();
    const { w, log } = watch(p);
    p.host({ type: "card", card: card("a") });
    expect(w.answer({ type: "answer", id: "zz", answer: { decision: "allow" } })).toBe(false);
    const open = w.card("a");
    const msg = open ? answerFor(open, 0) : null;
    expect(msg && w.answer(msg)).toBe(true);
    expect(p.sent).toEqual([{ type: "answer", id: "a", answer: { decision: "allow" } }]);
    p.emit("exit");
    expect(log.at(-2)).toBe("-a");
    expect(w.cards).toEqual([]);
  });
});

// vc's own types are not visible from here; the shapes used are the few calls below.
type VcHub = {
  cards: { cards(): Card[]; canUseTool(tool: string, input: unknown, opts: unknown): Promise<unknown> };
  connect(client: { send(m: unknown): void }): void;
  disconnect(client: { send(m: unknown): void }): void;
};

describe("card-watcher.ts against vc's real Hub over its host port", () => {
  async function session() {
    const { Hub } = await vcModule("src/server/session/hub.ts");
    const { SessionFiles } = await vcModule("src/server/session/session-files.ts");
    const { connectHostPort } = await vcModule("src/server/host-port.ts");
    const root = mkdtempSync(join(tmpdir(), "kladler-test-"));
    const hub: VcHub = new Hub({
      files: new SessionFiles(root, "app-session"),
      context: { cwd: "/repo", forkOf: null, sessionId: null },
      screenUrl: (id: string) => id,
      graceMs: 30,
    });
    // The two ends of the utilityProcess's port: vc's parentPort and main's UtilityProcess.
    const main = new FakePort();
    let toHost: ((e: { data: unknown }) => void) | undefined;
    main.postMessage = (msg) => toHost?.({ data: structuredClone(msg) });
    connectHostPort(hub, {
      postMessage: (msg: HostMsg) => main.host(structuredClone(msg)),
      on: (_event: "message", fn: (e: { data: unknown }) => void) => {
        toHost = fn;
      },
    });
    return { hub, main };
  }

  const ask = (hub: VcHub) =>
    hub.cards.canUseTool(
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
      { signal: new AbortController().signal, toolUseID: "t" },
    );

  it("answers a question card from the main process, and hears the answer the session took", async () => {
    const opened: Ask[] = [];
    const closed: [string, Closing][] = [];
    const s = await session();
    const w = new CardWatcher(
      s.main,
      { opened: (c) => opened.push(c), closed: (id, how) => closed.push([id, how]) },
      () => {},
    );
    // The list posted on connect came before the watcher here; vc's real host posts it after main listens.
    const result = ask(s.hub);
    await expect.poll(() => opened.length).toBe(1);
    const first = opened[0];
    const msg = first ? answerFor(first, 1) : null;
    expect(msg && w.answer(msg)).toBe(true);
    expect(await result).toMatchObject({
      behavior: "allow",
      updatedInput: { answers: { "Which layout?": "Rail right" } },
    });
    await expect.poll(() => closed).toEqual([[first?.id, { answer: { answers: { "Which layout?": "Rail right" } } }]]);
  });

  it("keeps a card open while only the main process is connected (window closed or hidden)", async () => {
    const s = await session();
    const tab = { send: () => {} };
    s.hub.connect(tab);
    const w = new CardWatcher(s.main, { opened: () => {}, closed: () => {} }, () => {});
    let settled = false;
    const result = ask(s.hub).then((r) => {
      settled = true;
      return r;
    });
    await expect.poll(() => w.cards.length).toBe(1);
    s.hub.disconnect(tab);
    await new Promise((r) => setTimeout(r, 120));
    expect(settled).toBe(false);
    const open = w.cards[0];
    const msg = open ? answerFor(open, 0) : null;
    if (msg) w.answer(msg);
    expect(await result).toMatchObject({ behavior: "allow" });
  });
});
