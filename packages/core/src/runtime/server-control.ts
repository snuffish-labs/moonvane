// What `moonvane --remote-control` asks the session host of its server, over a socket of its own: one JSON text each way.
// The words that need this socket are for whoever may open it, which the server's sessions may not (decision 2871).

import { createServer, type Socket } from "node:net";
import { createInterface } from "node:readline";
import { isObject } from "../json-file.js";
import type { HostMsg } from "../protocol.js";
import type { KeptSessions, Spawn } from "./kept-sessions.js";
import type { HostSessions } from "./session-server.js";

export type ServerAsk = { word: "status" | "pause" | "resume" } | { word: "stop"; session: string };

export type SessionState = "needs-you" | "working" | "done" | "idle" | "ended";

/** What is only on this server in a session's folder; `noRemote` where there is nowhere to push to. */
export type OnlyHere = { commits: number; files: number; noRemote?: true };

export type ServerSession = {
  id: string;
  name: string;
  folder: string;
  state: SessionState;
  /** Since when it is in that state, in ms since the epoch. */
  since: number;
  /** It stops once its turn is over. */
  stops: boolean;
  /** Null where git couldn't be read. */
  onlyHere: OnlyHere | null;
};

export type ServerStatus = { since: number; paused: boolean; sessions: ServerSession[] };
export type ServerAnswer = { status: ServerStatus } | { error: string };

const NEW_SESSION = "New session";
/** What a session that was working hears when you resume. */
const GO_ON = "I paused you, and you can go on now. Look first at what the step you were in has done.";

export function askOf(value: unknown): ServerAsk | null {
  const { word, session } = isObject(value) ? value : {};
  if (word === "status" || word === "pause" || word === "resume") return { word };
  return word === "stop" && typeof session === "string" ? { word, session } : null;
}

/** How a session is doing, by what it said that still holds. */
export function stateOf(said: readonly HostMsg[]): SessionState {
  const has = (holds: (msg: HostMsg) => boolean) => said.some(holds);
  if (has(({ type }) => type === "failed")) return "ended";
  const waits = (msg: HostMsg) =>
    (msg.type === "cards" && msg.cards.length > 0) ||
    (msg.type === "surfaces" && msg.surfaces.length > 0) ||
    (msg.type === "asked" && msg.asked !== null);
  if (has(waits)) return "needs-you";
  if (has((msg) => msg.type === "turn" || (msg.type === "background" && msg.tasks.length > 0))) return "working";
  return has(({ type }) => type === "work-done") ? "done" : "idle";
}

const valueOf = (args: readonly string[], flag: string): string | null => {
  const at = args.indexOf(flag);
  if (at >= 0) return args[at + 1] ?? null;
  return args.find((arg) => arg.startsWith(`${flag}=`))?.slice(flag.length + 1) ?? null;
};

export type ControlOpts = {
  kept: KeptSessions;
  onlyHere: (folder: string) => Promise<OnlyHere>;
  /** What Claude Code calls a conversation; null while it has no name. */
  titleOf: (conversation: string, folder: string) => Promise<string | null>;
};

export class ServerControl {
  private readonly started = Date.now();
  private readonly states = new Map<string, { state: SessionState; since: number }>();
  /** Those that stop once their turn is over. */
  private readonly stops = new Set<string>();

  constructor(
    private readonly sessions: HostSessions,
    private readonly opts: ControlOpts,
  ) {}

  /** Session `id` said something. */
  heard(id: string): void {
    const session = this.sessions.all().find((one) => one.id === id);
    if (!session) return;
    const state = stateOf(session.said);
    if (this.states.get(id)?.state !== state) this.states.set(id, { state, since: Date.now() });
    if (state !== "working" && this.stops.delete(id)) this.sessions.stop(id);
  }

  async answer(ask: ServerAsk): Promise<ServerAnswer> {
    if (ask.word === "stop") {
      if (!this.sessions.all().some(({ id }) => id === ask.session)) return { error: "That session isn't running." };
      this.stops.add(ask.session);
      this.heard(ask.session);
    }
    if (ask.word === "pause") this.pause();
    if (ask.word === "resume") this.resume();
    return { status: await this.status() };
  }

  /** Claude stops in each session that works. Paused twice, those of the first time still go on later. */
  private pause(): void {
    // One that waits for you does nothing until you answer, and a stop would take its question away.
    const working = this.sessions.all().filter(({ said }) => stateOf(said) === "working");
    const ids = working.map(({ id }) => id);
    this.opts.kept.pause([...new Set([...(this.opts.kept.paused ?? []), ...ids])]);
    for (const id of ids) this.sessions.tell(id, { type: "stop-turn" });
  }

  private resume(): void {
    for (const id of this.opts.kept.paused ?? [])
      this.sessions.tell(id, { type: "write", id: `resume-${Date.now()}`, text: GO_ON });
    this.opts.kept.pause(null);
  }

  private async status(): Promise<ServerStatus> {
    const running = new Set(this.sessions.all().map(({ id }) => id));
    const kept = this.opts.kept.all().filter(({ id }) => running.has(id));
    return {
      since: this.started,
      paused: this.opts.kept.paused !== null,
      sessions: await Promise.all(kept.map((spawn) => this.row(spawn))),
    };
  }

  private async row({ id, cwd, args }: Spawn): Promise<ServerSession> {
    const conversation = valueOf(args, "--resume");
    const [title, onlyHere] = await Promise.all([
      conversation === null ? null : this.opts.titleOf(conversation, cwd),
      this.opts.onlyHere(cwd).catch((err: Error) => {
        process.stderr.write(`moonvane: can't read what is only in ${cwd}: ${err.message}\n`);
        return null;
      }),
    ]);
    const { state, since } = this.states.get(id) ?? { state: "idle" as const, since: this.started };
    const name = title ?? valueOf(args, "--title") ?? NEW_SESSION;
    return { id, name, folder: cwd, state, since, stops: this.stops.has(id), onlyHere };
  }
}

/** Answers one ask on each line that comes to `socket`. */
export function serveControl(
  socket: string | { fd: number },
  answer: (ask: ServerAsk) => Promise<ServerAnswer>,
  onError: (err: Error) => void,
): () => void {
  const reply = async (line: Socket, text: string) => {
    let said: ServerAnswer;
    try {
      const ask = askOf(JSON.parse(text));
      said = ask
        ? await answer(ask)
        : { error: "The server's MoonVane doesn't know that word. It may be older or newer." };
    } catch (err) {
      said = { error: err instanceof Error ? err.message : String(err) };
    }
    line.end(`${JSON.stringify(said)}\n`);
  };
  const server = createServer((line) => {
    line.on("error", (err) => process.stderr.write(`moonvane: a command's line broke: ${err.message}\n`));
    createInterface({ input: line }).once("line", (text) => void reply(line, text));
  });
  server.on("error", onError);
  server.listen(socket);
  return () => server.close();
}
