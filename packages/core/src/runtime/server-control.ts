// What `moonvane --remote-control` asks the session host of its server, over a socket of its own: one JSON text each way.
// The words that need this socket are for whoever may open it, which the server's sessions may not (decision 2871).

import { createServer, type Socket } from "node:net";
import { createInterface } from "node:readline";
import { isObject } from "../json-file.js";
import type { HostMsg } from "../protocol.js";
import type { Kept, KeptSessions } from "./kept-sessions.js";
import type { HostSessions } from "./session-server.js";

export type ServerAsk =
  | { word: "status" | "pause" | "resume" | "accounts" }
  | { word: "stop"; session: string }
  | { word: "start"; repository: string; task: string };

export type SessionState = "needs-you" | "working" | "done" | "idle" | "ended";

/** What is only on this server in a session's folder; `noRemote` where there is nowhere to push to. */
export type OnlyHere = { commits: number; files: number; noRemote?: true };

export type ServerSession = {
  id: string;
  name: string;
  folder: string;
  state: SessionState;
  /** Why it ended, when that was by an error. */
  why: string | null;
  /** Since when it is in that state, in ms since the epoch. */
  since: number;
  /** It stops once its turn is over. */
  stops: boolean;
  /** Null where git couldn't be read. */
  onlyHere: OnlyHere | null;
};

export type ServerStatus = { since: number; paused: boolean; sessions: ServerSession[] };

/** A sign-in on the server; `missing` where the tool isn't there, and `failed` where it couldn't say. */
export type Account =
  { state: "in"; as: string | null } | { state: "out" | "missing" } | { state: "failed"; why: string };
/** `commits`: who git says made a commit. */
export type ServerAccounts = Record<"claude" | "github" | "azure" | "commits", Account>;

/** `started`: the session that a start gave. `accounts`: only when asked for, since looking takes seconds. */
export type ServerAnswer = { status: ServerStatus; started?: string; accounts?: ServerAccounts } | { error: string };

const NEW_SESSION = "New session";
/** How often a paused server looks for a session that works again, such as on what waited for its turn. */
const HOLDS_MS = 2_000;
/** What a session that was working hears when you resume. */
const GO_ON = "I paused you, and you can go on now. Look first at what the step you were in has done.";

export function askOf(value: unknown): ServerAsk | null {
  const { word, session, repository, task } = isObject(value) ? value : {};
  if (word === "status" || word === "pause" || word === "resume" || word === "accounts") return { word };
  if (word === "start" && typeof repository === "string" && typeof task === "string") return { word, repository, task };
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
  // A dev server runs until it is stopped, and Claude waits for none.
  const beside = (msg: HostMsg) => msg.type === "background" && msg.tasks.some(({ server }) => !server);
  if (has((msg) => msg.type === "turn" || beside(msg))) return "working";
  return has(({ type }) => type === "work-done") ? "done" : "idle";
}

const flagIn = (args: readonly string[], flag: string): string | null => {
  const at = args.indexOf(flag);
  if (at >= 0) return args[at + 1] ?? null;
  return args.find((arg) => arg.startsWith(`${flag}=`))?.slice(flag.length + 1) ?? null;
};

export type ControlOpts = {
  kept: KeptSessions;
  onlyHere: (folder: string) => Promise<OnlyHere>;
  /** Makes a session's own folder, a worktree of `repository`. */
  placeFor: (repository: string, task: string) => Promise<{ cwd: string; repository: string }>;
  accounts: () => Promise<ServerAccounts>;
  /** What Claude Code calls a conversation; null while it has no name. */
  titleOf: (conversation: string, folder: string) => Promise<string | null>;
};

export class ServerControl {
  private readonly started = Date.now();
  private readonly states = new Map<string, { state: SessionState; since: number }>();
  /** Those that were told in this run what they are to do. */
  private readonly told = new Set<string>();
  /** Those that were told to end, which can take a moment. */
  private readonly ending = new Set<string>();
  /** The start before: each waits for it, so git never runs twice at once in a clone. */
  private lastStart: Promise<unknown> = Promise.resolve();
  private holds: ReturnType<typeof setInterval> | undefined;

  constructor(
    private readonly sessions: HostSessions,
    private readonly opts: ControlOpts,
  ) {
    if (opts.kept.paused) this.pause();
  }

  /** Session `id` said something, or ended. */
  heard(id: string): void {
    const session = this.sessions.all().find((one) => one.id === id);
    if (!session) {
      this.states.delete(id);
      this.told.delete(id);
      this.ending.delete(id);
      return;
    }
    this.tellFirst(id, session.said);
    const state = stateOf(session.said);
    if (this.states.get(id)?.state !== state) this.states.set(id, { state, since: Date.now() });
    if (state !== "working" && this.keptAs(id)?.stops) this.end(id);
  }

  private end(id: string): void {
    if (this.ending.has(id)) return;
    this.ending.add(id);
    this.sessions.stop(id);
  }

  private keptAs(id: string): Kept | undefined {
    return this.opts.kept.all().find((one) => one.id === id);
  }

  async answer(ask: ServerAsk): Promise<ServerAnswer> {
    if (ask.word === "stop") {
      if (!this.sessions.all().some(({ id }) => id === ask.session)) return { error: "That session isn't running." };
      // Said twice, it doesn't wait: what runs beside its turns may never end.
      if (this.keptAs(ask.session)?.stops) this.end(ask.session);
      this.opts.kept.stopsAfter(ask.session);
      this.heard(ask.session);
    }
    if (ask.word === "start") {
      const start = this.lastStart.then(() => this.start(ask.repository, ask.task));
      this.lastStart = start.catch(() => undefined);
      const started = await start;
      return { status: await this.status(), started };
    }
    if (ask.word === "accounts") return { accounts: await this.opts.accounts(), status: await this.status() };
    if (ask.word === "pause") this.pause();
    if (ask.word === "resume") this.resume();
    return { status: await this.status() };
  }

  private async start(repository: string, task: string): Promise<string> {
    const refuses = () => {
      if (this.opts.kept.paused) throw new Error("The server is paused, so nothing new starts. Resume it first.");
    };
    refuses();
    if (task.trim() === "") throw new Error("Say what the session is to do.");
    const place = await this.opts.placeFor(repository, task);
    // Paused while git made the folder.
    refuses();
    // In one word: it may look like a flag.
    const args = [`--title=${task.trim().split("\n")[0]}`, "--worktree-of", place.repository];
    return this.sessions.start({ cwd: place.cwd, args, trusted: "{}", first: task });
  }

  /** Has a session begin on its task as soon as it can hear, also after a restart that came before Claude had it. */
  private tellFirst(id: string, said: readonly HostMsg[]): void {
    const first = this.keptAs(id)?.first;
    if (first === undefined || this.opts.kept.paused || this.told.has(id) || !said.some(({ type }) => type === "ready"))
      return;
    this.told.add(id);
    this.sessions.tell(id, { type: "write", id: "first", text: first });
  }

  /** Claude stops in each session that works. Paused twice, those of the first time still go on later. */
  private pause(): void {
    this.stopWorking();
    clearInterval(this.holds);
    this.holds = setInterval(() => this.stopWorking(), HOLDS_MS).unref();
  }

  private stopWorking(): void {
    // One that waits for you does nothing until you answer, and a stop would take its question away.
    const working = this.sessions.all().filter(({ said }) => stateOf(said) === "working");
    const ids = working.map(({ id }) => id);
    const { paused } = this.opts.kept;
    const stopped = new Set([...(paused ?? []), ...ids]);
    if (stopped.size !== paused?.length) this.opts.kept.pause([...stopped]);
    for (const id of ids) this.sessions.tell(id, { type: "stop-turn", beside: true });
  }

  private resume(): void {
    clearInterval(this.holds);
    const stopped = this.opts.kept.paused ?? [];
    this.opts.kept.pause(null);
    for (const { id, said } of this.sessions.all()) {
      const knowsTask = this.keptAs(id)?.first === undefined || this.told.has(id);
      if (!knowsTask) this.tellFirst(id, said);
      else if (stopped.includes(id)) this.sessions.tell(id, { type: "write", id: `resume-${Date.now()}`, text: GO_ON });
    }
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

  private async row({ id, cwd, args }: Kept): Promise<ServerSession> {
    const conversation = flagIn(args, "--resume");
    const [title, onlyHere] = await Promise.all([
      conversation === null ? null : this.opts.titleOf(conversation, cwd),
      this.opts.onlyHere(cwd).catch((err: Error) => {
        process.stderr.write(`moonvane: can't read what is only in ${cwd}: ${err.message}\n`);
        return null;
      }),
    ]);
    const { state, since } = this.states.get(id) ?? { state: "idle" as const, since: this.started };
    const name = title ?? flagIn(args, "--title") ?? NEW_SESSION;
    const said = this.sessions.all().find((one) => one.id === id)?.said ?? [];
    const why = said.flatMap((msg) => (msg.type === "failed" ? [msg.error] : []))[0] ?? null;
    return {
      id,
      name,
      folder: cwd,
      state,
      why,
      since,
      stops: this.keptAs(id)?.stops === true && !this.ending.has(id),
      onlyHere,
    };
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
    const lines = createInterface({ input: line }).once("line", (text) => void reply(line, text));
    // A space before the answer, which can take a while: systemd takes the line also where no host is there to answer.
    line.write(" ");
    // It says the line's errors again, which already said them.
    lines.on("error", () => undefined);
  });
  server.on("error", onError);
  server.listen(socket);
  return () => server.close();
}
