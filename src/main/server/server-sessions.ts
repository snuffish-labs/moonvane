// The sessions on your own server, as MoonVane has them here (decision 2905): a line to its session host over the
// system's own SSH, which comes back by itself. Nothing here knows a process on the server by its number: those are for
// that computer, and ending one here would end another program's. No Electron import, so tests go through a real host.

import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { Duplex } from "node:stream";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import type { Asked, ServerNews, ServerRepository, Standing } from "@moonvane/core/host-line";
import {
  type AnswersCall,
  type HostMsg,
  hostMsgOf,
  type MainMsg,
  type ProviderId,
  poolHostMsgOf,
} from "@moonvane/core/protocol";
import type { ServerAsk, ServerLimits, ServerSession, StartPicks } from "@moonvane/core/server-control";
import { fullName, type Place } from "../../shared/place.js";
import { afterReview, type SentComment, settling, withAnswers } from "../../shared/sent-comments.js";
import type { ViewWord } from "../../shared/terminal.js";
import { HostProcess, sessionChannel } from "../sessions/host-process.js";
import type { SessionInfo } from "../sessions/sessions.js";
import { reviewsThere } from "./server-reviews.js";

const unzip = promisify(gunzip);

/** SSH's own handshake, and a server that has to start its host first. */
const ANSWERS_MS = 30_000;
/** A line that is cut for less than this and comes back is no news. */
const CUT_MS = 10_000;
/** How long to wait before each try, and from then on. */
const AGAIN_MS = [500, 2_000, 5_000, 15_000, 30_000];

/** A line that stood this long wasn't cut by what cut the one before. */
const STOOD_MS = 60_000;

/** Why Claude can't have what it asked MoonVane for. */
const NOT_THERE = "That is only for sessions on the computer that MoonVane runs on. This one is on a server.";

/** What the window knows of the server itself. */
export type ServerState = {
  address: string;
  name: string;
  /** MoonVane has reached it since you turned to it. */
  reached: boolean;
  paused: boolean;
  /** Since when MoonVane can't reach it, and why; null while it does. */
  lost: { since: number; why: string } | null;
  /** The repositories it can start a session in; null until it is reached, and where its MoonVane is too old for that. */
  repositories: readonly ServerRepository[] | null;
  /** Since when it runs; null until it is reached, and where its MoonVane is too old to be asked about itself. */
  since: number | null;
  /** Null until it is reached, and where its MoonVane is too old to have them. */
  limits: ServerLimits | null;
  /** Which provider new sessions on this server use when none is picked. */
  defaultProvider?: ProviderId;
  /** The repositories there whose settings load without asking, by name. */
  trusted: readonly string[];
  sessions: readonly ServerRow[];
};

/** What Settings › Your server asks. */
export type PageAsk = Extract<
  ServerAsk,
  { word: "about" | "pause" | "resume" | "sign-out" | "delete" | "forget" | "limits" | "provider" }
>;
const PAGE_WORDS = ["about", "pause", "resume", "sign-out", "delete", "forget", "limits", "provider"];
export const isPageAsk = (ask: ServerAsk | null): ask is PageAsk => ask !== null && PAGE_WORDS.includes(ask.word);

/** A session there, as Settings counts it. `id` is the window's. */
export type ServerRow = Pick<ServerSession, "id" | "state" | "repository" | "onlyHere" | "provider">;

export type ServerEvents = {
  /** The list, or how the server is. */
  changed(): void;
  message(id: string, msg: HostMsg): void;
  /** It runs, and it is known where: it can be told what you chose for sessions there. */
  ready(id: string): void;
  /** It ended, or can't be reached: `cut` when it goes on there. */
  gone(id: string, cut: boolean): void;
  log(text: string): void;
};

/** The host's name in an address for SSH: `sam@north.example.com` is `north`. */
const nameIn = (address: string) => address.replace(/^.*@/, "").split(".")[0] || address;

/** A line that is frozen counts as cut after 15 s. */
const SSH = ["ConnectTimeout=15", "ServerAliveInterval=5", "ServerAliveCountMax=3"].flatMap((one) => ["-o", one]);
/** In full: SSH runs it without your shell's own settings, where the PATH may be shorter. */
const COMMAND = "/usr/local/bin/moonvane --remote-control";

/** The line to `address`, as `ssh` in a terminal would go there, with the same keys and settings. It asks nothing. */
export const dialServer = (address: string): ChildProcessWithoutNullStreams =>
  spawn("ssh", ["-T", "-o", "BatchMode=yes", ...SSH, "--", address, `${COMMAND} line`]);

/** What shows the server's own view in a terminal, opened on `word`. SSH can ask you there. */
export const viewOf = (address: string, word: ViewWord | null) => ({
  shell: "ssh",
  args: ["-t", ...SSH, "--", address, word === null ? COMMAND : `${COMMAND} view ${word}`],
});

/** The answer to what a session asks that only a session here can have; null for any other message. */
function refusal(msg: HostMsg): MainMsg | null {
  if (msg.type === "app") return { type: "app-answered", ask: msg.ask, error: NOT_THERE };
  if (msg.type === "coordinate") return { type: "coordinated", ask: msg.ask, error: NOT_THERE };
  if (msg.type === "feed") return { type: "feed", ask: msg.ask, value: { error: NOT_THERE } };
  return null;
}

type Channel = ReturnType<typeof sessionChannel>["port1"];

export class ServerSessions {
  private host: HostProcess | null = null;
  private child: ChildProcessWithoutNullStreams | null = null;
  private readonly ports = new Map<string, Channel>();
  private rows: ServerSession[] = [];
  /** What each asks at the end of its turn, and what it runs beside it. */
  private readonly says = new Map<string, Pick<SessionInfo, "asked" | "background">>();
  /** What you asked for changes with, by `keyOf`: it stays while the line is cut. */
  private readonly comments = new Map<string, SentComment[]>();
  /** What those that went home are kept by here: between the two lists too, nothing of theirs is anyone's to clear. */
  private readonly moving = new Set<string>();
  /** Those that run, and whose repository the server hasn't said yet. */
  private readonly unplaced = new Set<string>();
  /** The server has said which sessions it has, since the line was there. */
  private known = false;
  private address: string | null = null;
  private name = "";
  private reached = false;
  private paused = false;
  private lost: ServerState["lost"] = null;
  private repositories: ServerState["repositories"] = null;
  private since: number | null = null;
  private limits: ServerLimits | null = null;
  private defaultProvider: ProviderId = "claude";
  private trusted: readonly string[] = [];
  /** The server can be asked what its sessions changed. */
  private canReview = false;
  /** Its sessions can come home. */
  private letsGo = false;
  private cut: ReturnType<typeof setTimeout> | undefined;
  private again: ReturnType<typeof setTimeout> | undefined;
  private tries = 0;
  private cameAt = 0;
  /** No line is there or on its way: it waits for its next try, or for you where another MoonVane has the server. */
  private waits = false;
  private taken = false;
  /** Why the line ended last, which every try would say again. */
  private said = "";

  constructor(
    private readonly events: ServerEvents,
    private readonly dial = dialServer,
    private readonly cutMs = CUT_MS,
  ) {}

  /** Null while you have no server. */
  get state(): ServerState | null {
    const { address, name, reached, paused, lost, repositories, since, limits, defaultProvider, trusted } = this;
    if (address === null) return null;
    const sessions = this.rows.map(({ id, state, repository, onlyHere, provider }) => ({
      ...{ id: this.idOf(id), state, repository, onlyHere },
      ...(provider !== undefined && { provider }),
    }));
    return { address, name, reached, paused, lost, repositories, since, limits, defaultProvider, trusted, sessions };
  }

  /** Follows the server at `address` from here on, or none. The one before goes on with its sessions. */
  turn(address: string | null): void {
    if (address === this.address) return;
    const { child } = this;
    this.child = this.host = null;
    child?.kill();
    clearTimeout(this.cut);
    clearTimeout(this.again);
    this.cut = this.again = undefined;
    this.waits = this.taken = this.known = this.reached = false;
    for (const id of [...this.ports.keys()]) this.drops(id, true);
    this.address = address;
    this.name = nameIn(address ?? "");
    this.rows = [];
    this.paused = false;
    this.repositories = null;
    this.since = null;
    this.limits = null;
    this.defaultProvider = "claude";
    this.trusted = [];
    this.canReview = this.letsGo = false;
    this.lost = null;
    this.tries = 0;
    this.said = "";
    this.events.changed();
    this.start();
  }

  /** An id of the window's for session `id` there. The server counts its own, and so does MoonVane. */
  private idOf(id: string): string {
    return `server-${id}`;
  }

  list(): SessionInfo[] {
    const { name, lost } = this;
    return this.rows.map(({ id, name: title, folder, place, since, repository, held, onlyHere, provider }) => ({
      ...{ id: this.idOf(id), cwd: folder, title, state: "running" as const, startedAt: since, activeAt: since },
      ...(provider !== undefined && { provider }),
      ...{ repository: place, place },
      ...this.says.get(this.idOf(id)),
      ...this.commentsOf(this.idOf(id)),
      // Your review's drafts are kept by it.
      link: `${this.keys}${id} ${folder}`,
      server: {
        name,
        ...(repository !== null && { repository }),
        ...(held && { held }),
        ...(lost && { lostAt: lost.since }),
        ...(onlyHere && { onlyHere }),
        ...(this.letsGo && { comesHome: true as const }),
      },
    }));
  }

  /** What changed in the folders there. */
  readonly reviews = reviewsThere(async (id, call, given) => {
    const session = this.rowOf(id)?.id;
    if (session === undefined) throw new Error(`MoonVane can't reach ${this.name} now.`);
    return (await this.hostFor(this.canReview).asks({ word: "review", session, call, given })).review;
  });

  commentsOf(id: string): Pick<SessionInfo, "comments"> {
    const comments = this.comments.get(this.keyOf(id) ?? "");
    return comments ? { comments } : {};
  }

  private keepComments(id: string, comments: SentComment[]): void {
    const key = this.keyOf(id);
    if (key === undefined) return;
    if (comments.length > 0) this.comments.set(key, comments);
    this.events.changed();
  }

  /** You sent a review of session `id`, with these comments when you asked for changes. */
  commentsSent(id: string, sent: SentComment[]): void {
    this.keepComments(id, afterReview(this.commentsOf(id).comments ?? [], sent));
  }

  settleComment(id: string, n: number): void {
    this.keepComments(id, settling(this.commentsOf(id).comments ?? [], n));
  }

  private answers(id: string, call: AnswersCall): { text: string } | { error: string } {
    const answered = withAnswers(this.commentsOf(id).comments ?? [], call);
    if ("error" in answered) return answered;
    this.keepComments(id, answered.comments);
    return { text: answered.text };
  }

  private start(): void {
    void this.connect().catch((err: Error) => this.events.log(err.message));
  }

  /** Tries at once, as when this computer wakes or you come back to MoonVane. */
  tryNow(): void {
    if (!this.waits) return;
    clearTimeout(this.again);
    this.start();
  }

  /** Tells session `id` something; false when it isn't there to hear it. */
  send(id: string, msg: Exclude<MainMsg, { type: "tab" }>): boolean {
    const port = this.portOf(id);
    port?.postMessage(msg);
    return port !== undefined;
  }

  /** Hands a window's tab to session `id`; false when it isn't there. */
  connectTab(id: string, tab: unknown): boolean {
    const port = this.portOf(id);
    port?.postMessage({ type: "tab" }, [tab]);
    return port !== undefined;
  }

  /** While the line is cut nothing would get there. */
  private portOf(id: string): Channel | undefined {
    return this.host ? this.ports.get(id) : undefined;
  }

  /** Where session `id` works, for what is kept by place; null while the server hasn't said. */
  placeOf(id: string): string | null {
    const row = this.known && this.rowOf(id);
    return row ? `${this.name}:${row.place.id}` : null;
  }

  /** What session `id` is called where its messages are kept over a quit; undefined when it isn't one of its. */
  keyOf(id: string): string | undefined {
    const row = this.rowOf(id);
    // The folder too: the server counts its sessions anew once it has none.
    return row && `${this.keys}${row.id} ${row.folder}`;
  }

  /** Whether `key` is of a session that may still be there, or on another server, which goes on without this one. */
  mayHave(key: string): boolean {
    if (!key.startsWith("server ")) return false;
    return (
      this.moving.has(key) ||
      !this.known ||
      !key.startsWith(this.keys) ||
      this.rows.some((row) => key === this.keyOf(this.idOf(row.id)))
    );
  }

  private get keys(): string {
    return `server ${this.address} `;
  }

  private rowOf(id: string): ServerSession | undefined {
    return this.rows.find((row) => this.idOf(row.id) === id);
  }

  /** Ends session `id` on the server; false when it isn't one of its. Throws while the server can't be reached. */
  stop(id: string): boolean {
    if (!this.rowOf(id)) return false;
    if (!this.host || !this.ports.has(id)) throw new Error(`MoonVane can't reach ${this.name} now.`);
    this.host.postMessage({ type: "stop", id: id.slice(this.idOf("").length) });
    return true;
  }

  private named(repository: Place): string | undefined {
    return this.repositories?.find(({ place }) => place === repository.id)?.name;
  }

  /** You may start a session in `repository`: the server looks anew for it, when it isn't known to have it. */
  looksFor(repository: Place): void {
    if (!this.host || !this.repositories || this.named(repository) !== undefined) return;
    this.host
      .asks({ word: "status" })
      .catch((err: Error) => this.events.log(`the server didn't say which repositories it has: ${err.message}`));
  }

  /** Starts a session on `task` in the server's own clone of `repository`. Resolves with its id once it is listed. */
  async startIn(repository: Place, task: string, picks: StartPicks): Promise<string> {
    const { host, name } = this;
    if (!host) throw new Error(`MoonVane can't reach ${name} now.`);
    const there = this.named(repository);
    if (there === undefined) throw new Error(`${name} doesn't have ${fullName(repository)}. Clone it there first.`);
    const { started: id } = await host.asks({ word: "start", repository: there, task, ...picks });
    if (id === null) throw new Error(`${name} didn't say which session it started.`);
    return this.idOf(id);
  }

  /** What is known of session `id`, which is to come home. Throws when it can't now. */
  goingHome(id: string): { name: string; title: string; repository: Place; link: string } {
    const row = this.rowOf(id);
    const link = this.keyOf(id);
    this.hostFor(this.letsGo);
    if (!row || link === undefined) throw new Error(`${this.name} doesn't have that session any more.`);
    this.moving.add(link);
    return { name: this.name, title: row.name, repository: row.place, link };
  }

  /** What comes home with session `id`. Claude is stopped for it, and the session stays until it `leaves`. */
  async packed(id: string): Promise<unknown> {
    const parts: Buffer[] = [];
    let at = 0;
    for (let size = 1; at < size; ) {
      const { home } = await this.asksOf(id, (session) => ({ word: "home", session, at }));
      const part = Buffer.from(home?.part ?? "", "base64");
      if (!home || part.length === 0) throw new Error(`${this.name} didn't send all of it.`);
      parts.push(part);
      at += part.length;
      size = home.size;
    }
    return JSON.parse((await unzip(Buffer.concat(parts))).toString());
  }

  /** All of session `id` is here, so it ends there. Rejects when it went on meanwhile, and then it stays. */
  async leaves(id: string): Promise<void> {
    await this.asksOf(id, (session) => ({ word: "left", session }));
  }

  /** The session that was `packed` last couldn't come after all, so it goes on there. */
  async stays(): Promise<void> {
    await this.hostFor(this.letsGo).asks({ word: "stays" });
  }

  private asksOf(id: string, ask: (session: string) => ServerAsk): Promise<Asked> {
    const session = this.rowOf(id)?.id;
    if (session === undefined) throw new Error(`MoonVane can't reach ${this.name} now.`);
    return this.hostFor(this.letsGo).asks(ask(session));
  }

  /** Has the server do what Settings asks, or say it. */
  async asks(ask: PageAsk): Promise<Asked> {
    return this.hostFor(ask.word === "limits" ? this.limits !== null : this.since !== null).asks(ask);
  }

  /** The host, for an ask that it `knows`: it would take one that it can't read for a broken line. */
  private hostFor(knows: boolean): HostProcess {
    const { host, name } = this;
    if (!host) throw new Error(`MoonVane can't reach ${name} now.`);
    if (!knows) throw new Error(`The MoonVane on ${name} is too old for that. Update it there first.`);
    return host;
  }

  private async connect(): Promise<void> {
    this.again = undefined;
    this.waits = this.taken = false;
    if (this.address === null) return;
    const child = this.dial(this.address);
    this.child = child;
    let said = "";
    child.stderr.on("data", (text: Buffer) => {
      said = `${said}${text}`.slice(-2_000);
    });
    // Its types only know the web's streams, and it takes Node's as well.
    const line = Duplex.from({ readable: child.stdout, writable: child.stdin } as never) as Duplex;
    const ended = new Promise<string>((resolve) => {
      child.once("error", (err) => resolve(`ssh didn't start: ${err.message}`));
      child.once("close", () => resolve(said.trim().split("\n").at(-1) ?? ""));
    });
    void ended.then(() => line.destroy());
    const host = new HostProcess("", undefined, null);
    let why = "The line was cut.";
    line.on("error", (err: NodeJS.ErrnoException) => {
      // Else it said something that this side can't read.
      if (err.code !== "ERR_STREAM_PREMATURE_CLOSE") why = err.message;
      child.kill();
    });
    try {
      const standing = await host.greets(line, ANSWERS_MS);
      if (this.child !== child) return void child.kill();
      if (standing) this.follow(host, standing);
      else why = "It hung up at once. Its MoonVane may be older or newer than this one.";
    } catch {
      why = "It doesn't answer.";
    }
    if (this.host !== host) child.kill();
    // What SSH or the server's end says of it is nearer to the cause.
    const last = await ended;
    if (this.child === child) this.goes(host, last || why);
  }

  private follow(host: HostProcess, standing: readonly Standing[]): void {
    this.host = host;
    this.cameAt = Date.now();
    // It may have given a session of before its cut the id of another by now, in another repository.
    this.known = false;
    clearTimeout(this.cut);
    this.cut = undefined;
    const back = this.lost !== null;
    this.lost = null;
    // What was on its way when you turned to another server is of the one before.
    const its =
      <T>(hear: (said: T) => void) =>
      (said: T) => {
        if (this.host === host) hear(said);
      };
    host.on(
      "starts",
      its((id: string) => this.takes(host, id)),
    );
    host.on(
      "server",
      its((news: ServerNews) => this.hears(news)),
    );
    host.on(
      "taken",
      its(() => {
        this.taken = true;
      }),
    );
    host.on(
      "message",
      its((data: unknown) => {
        const msg = poolHostMsgOf(data);
        if (msg?.type === "exit") this.drops(this.idOf(msg.id), false);
      }),
    );
    const before = [...this.ports.keys()];
    this.ports.clear();
    for (const { id, said } of standing) {
      this.takes(host, id);
      for (const msg of said) this.heard(this.idOf(id), msg);
    }
    // They ended while the line was cut.
    for (const id of before) if (!this.ports.has(id)) this.events.gone(id, false);
    host.hears();
    if (back) this.events.changed();
  }

  /** Session `there` of the server is one of the window's from here on. */
  private takes(host: HostProcess, there: string): void {
    const id = this.idOf(there);
    const { port1, port2 } = sessionChannel();
    this.ports.set(id, port1);
    // What it said of itself before a cut, it says again.
    this.says.delete(id);
    port1.on("message", ({ data }: { data: unknown }) => {
      const msg = hostMsgOf(data);
      if (!msg) return this.events.log(`ignored a message from ${id}: ${JSON.stringify(data).slice(0, 200)}`);
      const refused =
        msg.type === "app" && msg.call.tool === "answer_comments"
          ? { type: "app-answered" as const, ask: msg.ask, ...this.answers(id, msg.call) }
          : refusal(msg);
      if (refused) port1.postMessage(refused);
      if (this.host === host) this.heard(id, msg);
    });
    port1.start();
    host.takes(there, port2);
  }

  private heard(id: string, msg: HostMsg): void {
    this.events.message(id, msg);
    if (msg.type === "ready") {
      if (this.placeOf(id) !== null) this.events.ready(id);
      else this.unplaced.add(id);
    }
    if (msg.type !== "asked" && msg.type !== "background") return;
    const { asked, background } = this.says.get(id) ?? {};
    const now = msg.type === "asked" ? { asked: msg.asked, background } : { asked, background: msg.tasks };
    this.says.set(id, {
      ...(now.asked && { asked: now.asked }),
      ...(now.background && now.background.length > 0 && { background: now.background }),
    });
    this.events.changed();
  }

  private hears({
    name,
    since,
    paused,
    sessions,
    repositories,
    reviews,
    homes,
    limits,
    defaultProvider,
    trusted,
  }: ServerNews): void {
    this.name = name;
    this.paused = paused;
    this.since = since ?? null;
    this.limits = limits ?? null;
    this.defaultProvider = defaultProvider ?? "claude";
    this.trusted = trusted ?? [];
    this.canReview = reviews === true;
    this.letsGo = homes === true;
    this.repositories = repositories ?? null;
    this.reached = true;
    this.rows = sessions;
    this.known = true;
    this.events.changed();
    for (const id of this.unplaced) {
      if (!this.rowOf(id)) continue;
      this.unplaced.delete(id);
      this.events.ready(id);
    }
  }

  private drops(id: string, cut: boolean): void {
    this.ports.get(id)?.close();
    this.unplaced.delete(id);
    if (this.ports.delete(id)) this.events.gone(id, cut);
  }

  /** The line is gone, or never came. */
  private goes(host: HostProcess, last: string): void {
    const why = this.taken ? "Another MoonVane uses it now." : last;
    if (this.host === host) {
      this.host = null;
      if (Date.now() - this.cameAt > STOOD_MS) this.tries = 0;
      for (const port of this.ports.values()) port.close();
    }
    const since = Date.now();
    const loses = () => {
      this.lost = { since: this.lost?.since ?? since, why };
      for (const id of [...this.ports.keys()]) this.drops(id, true);
      this.events.changed();
    };
    // At the start nothing is there that could come back unseen.
    if (this.lost || this.ports.size === 0) loses();
    else this.cut ??= setTimeout(loses, this.cutMs);
    if (why !== this.said) this.events.log(`the line to the server ended: ${why}`);
    this.said = why;
    this.waits = true;
    // The two would take it from each other for ever. You are at the other one, until you come back to this.
    if (this.taken) return;
    this.again = setTimeout(() => this.start(), AGAIN_MS[Math.min(this.tries, AGAIN_MS.length - 1)]);
    this.tries += 1;
  }
}
