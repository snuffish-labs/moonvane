import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { type CardSocket, CardWatcher } from "../src/card-watcher.js";
import { answerFor } from "../src/cards.js";
import { wsUrlOf } from "../src/shell.js";
import type { Card, CardServerMsg } from "../src/vc-protocol.js";

/**
 * vc with its dependencies installed (`npm run vc:install`): the integration tests start its real AppServer and
 * Hub from source. VC_HOME names another copy. Without installed dependencies they are skipped; CI installs them.
 */
function vcHome(): string | null {
  const home = process.env.VC_HOME
    ? resolve(process.env.VC_HOME)
    : resolve(import.meta.dirname, "..", "packages", "vc");
  return existsSync(join(home, "node_modules")) ? home : null;
}
const VC_HOME = vcHome();
const vcModule = (path: string) => import(pathToFileURL(join(VC_HOME!, path)).href);

/** A socket the test drives by hand. */
class FakeSocket implements CardSocket {
  sent: string[] = [];
  private handlers: Record<string, ((d?: unknown) => void)[]> = {};
  send(d: string) {
    this.sent.push(d);
  }
  close() {
    this.emit("close");
  }
  on(event: string, fn: (d?: unknown) => void) {
    (this.handlers[event] ??= []).push(fn);
  }
  emit(event: string, d?: unknown) {
    for (const fn of this.handlers[event] ?? []) fn(d);
  }
  server(msg: CardServerMsg | Record<string, unknown>) {
    this.emit("message", JSON.stringify(msg));
  }
}

const card = (id: string): Card => ({ id, kind: "approval", tool: "Bash", detail: "ls", rule: null });

describe("card-watcher.ts with a fake socket", () => {
  it("follows hello, card and card-closed, and drops cards a later hello lacks", () => {
    const s = new FakeSocket();
    const log: string[] = [];
    const w = new CardWatcher(s, {
      opened: (c) => log.push(`+${c.id}`),
      closed: (id) => log.push(`-${id}`),
      count: (n) => log.push(`#${n}`),
    });
    s.server({ type: "hello", cards: [card("a")] });
    s.server({ type: "card", card: card("b") });
    s.server({ type: "card", card: card("b") });
    s.server({ type: "card-closed", id: "a" });
    s.server({ type: "hello", cards: [card("c")] });
    s.emit("message", "not json");
    expect(log).toEqual(["+a", "#1", "+b", "#2", "-a", "#1", "-b", "#0", "+c", "#1"]);
    expect(w.cards.map((c) => c.id)).toEqual(["c"]);
  });

  it("sends an answer only for an open card; a closed socket closes every card", () => {
    const s = new FakeSocket();
    const closed: string[] = [];
    const w = new CardWatcher(s, { opened: () => {}, closed: (id) => closed.push(id) });
    s.server({ type: "card", card: card("a") });
    expect(w.answer({ type: "answer", id: "zz", answer: { decision: "allow" } })).toBe(false);
    expect(w.answer(answerFor(w.card("a")!, 0)!)).toBe(true);
    expect(JSON.parse(s.sent[0]!)).toEqual({ type: "answer", id: "a", answer: { decision: "allow" } });
    s.close();
    expect(closed).toEqual(["a"]);
    expect(w.cards).toEqual([]);
  });
});

// vc's own types are not visible from here; the shapes used are the few calls below.
type VcServer = {
  url: string;
  listen(port: number): Promise<number>;
  close(): Promise<void>;
  screenUrl(id: string): string;
};
type VcHub = { cards: { cards(): Card[]; canUseTool(tool: string, input: unknown, opts: unknown): Promise<unknown> } };

describe.skipIf(!VC_HOME)("card-watcher.ts against a real vc server", () => {
  let server: VcServer;
  let hub: VcHub;

  beforeEach(async () => {
    const { AppServer } = await vcModule("src/server/http/http.ts");
    const { Hub } = await vcModule("src/server/session/hub.ts");
    const { SessionFiles } = await vcModule("src/server/session/session-files.ts");
    const root = mkdtempSync(join(tmpdir(), "kladler-test-"));
    const web = join(root, "web-dist");
    const runtime = join(root, "runtime-dist");
    mkdirSync(web, { recursive: true });
    mkdirSync(runtime, { recursive: true });
    writeFileSync(join(web, "index.html"), "<!DOCTYPE html><div id=root></div>");
    writeFileSync(join(runtime, "runtime.js"), "");
    writeFileSync(join(runtime, "frame.css"), "");
    hub = new Hub({
      files: new SessionFiles(root, "app-session"),
      context: { cwd: "/repo", forkOf: null, sessionId: null },
      screenUrl: (id: string) => server.screenUrl(id),
      graceMs: 30,
    });
    server = new AppServer({ hub, screenCap: "c".repeat(32), webDist: web, runtimeDist: runtime });
    await server.listen(0);
  });

  afterEach(async () => {
    await server.close();
  });

  /** The main process's socket: Node's `ws`, which sends no Origin. */
  const connect = () =>
    new Promise<WebSocket>((resolve, reject) => {
      const ws = new WebSocket(wsUrlOf(server.url));
      ws.once("open", () => resolve(ws));
      ws.once("error", reject);
    });

  const signal = () => new AbortController().signal;
  const ask = () =>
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
      { signal: signal(), toolUseID: "t" },
    );

  it("answers a question card from the main process", async () => {
    const opened: Card[] = [];
    const closed: string[] = [];
    const ws = await connect();
    const w = new CardWatcher(ws, { opened: (c) => opened.push(c), closed: (id) => closed.push(id) });
    await expect.poll(() => hub.cards.cards().length === 0 && opened.length === 0).toBe(true);
    const result = ask();
    await expect.poll(() => opened.length).toBe(1);
    expect(w.answer(answerFor(opened[0]!, 1)!)).toBe(true);
    expect(await result).toMatchObject({
      behavior: "allow",
      updatedInput: { answers: { "Which layout?": "Rail right" } },
    });
    await expect.poll(() => closed).toEqual([opened[0]!.id]);
    w.close();
  });

  it("keeps a card open while only the main process is connected (window closed or hidden)", async () => {
    const tab = await connect();
    const ws = await connect();
    const w = new CardWatcher(ws, { opened: () => {}, closed: () => {} });
    let settled = false;
    const result = ask().then((r) => {
      settled = true;
      return r;
    });
    await expect.poll(() => w.cards.length).toBe(1);
    tab.close();
    await new Promise((r) => setTimeout(r, 120));
    expect(settled).toBe(false);
    w.answer(answerFor(w.cards[0]!, 0)!);
    expect(await result).toMatchObject({ behavior: "allow" });
    w.close();
  });

  it("without it, the last tab going denies the card (the case the main process's socket prevents)", async () => {
    const tab = await connect();
    const result = ask();
    await expect.poll(() => hub.cards.cards().length).toBe(1);
    tab.close();
    expect(await result).toMatchObject({ behavior: "deny" });
  });
});
