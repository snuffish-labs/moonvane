// What `moonvane --remote-control` asks the session host of its server, over a socket of its own: one JSON text each way.
// The words that need this socket are for whoever may open it, which the server's sessions may not (decision 2871).

import { createServer, type Socket } from "node:net";
import { hostname } from "node:os";
import { basename } from "node:path";
import { createInterface } from "node:readline";
import { MAX_ANSWER } from "../cards/cards.js";
import { isObject } from "../json-file.js";
import {
  type HostMsg,
  isProviderId,
  type LatestTurn,
  type MainMsg,
  PERMISSION_MODES,
  type PermissionMode,
  type ProviderId,
  type RateLimit,
} from "../protocol.js";
import type { AskedOf, ServerRepository } from "./host-line.js";
import type { Kept, KeptSessions } from "./kept-sessions.js";
import { Leaves } from "./server-home.js";
import {
  ALERTS,
  alertsIn,
  type HeldBack,
  LIMITS,
  limitsIn,
  planFullUntil,
  type ServerAlerts,
  type ServerLimits,
} from "./server-limits.js";
import { answerTo, type Given, givenOf, tooLong, type Waits, waitsOf } from "./server-look.js";
import type { HostControl, HostSessions } from "./session-server.js";

export { ALERTS, type HeldBack, LIMITS, type ServerAlerts, type ServerLimits } from "./server-limits.js";
export type { Given, Waits } from "./server-look.js";

export type ServerAsk =
  | { word: "status" | "accounts" }
  | { word: "pause" | "resume" | "about" }
  /** An update waits for the sessions that work, so nothing new begins for a moment. It asks again until they are done. */
  | { word: "hold" }
  | { word: "sign-out"; account: SignIn }
  | PhonesAsk
  /** What Review asks of a session's folder, as it is asked of one on the computer MoonVane runs on. */
  | { word: "review"; session: string; call: string; given: unknown[] }
  /** What of a session that goes home stands at byte `at`. */
  | { word: "home"; session: string; at: number }
  /** All of it is there, so it ends here. */
  | { word: "left"; session: string }
  /** It couldn't come after all. */
  | { word: "stays" }
  /** What the view shows, with more of the session it has open. */
  | { word: "look"; session: string | null }
  | { word: "answer"; session: string; asked: string; given: Given }
  | { word: "stop"; session: string }
  /** Takes back the trust in a repository that `trusted` names. */
  | { word: "forget"; repository: string }
  /** Changes those it has. */
  | { word: "limits"; limits: Partial<ServerLimits> }
  /** Changes which alerts go to paired phones. */
  | { word: "alerts"; alerts: Partial<ServerAlerts> }
  /** Reads or changes which AI provider new sessions start with. */
  | { word: "provider"; provider?: ProviderId }
  | { word: "clone"; address: string }
  /** Until it is `sure` it only says what would be lost. */
  | { word: "delete"; repository: string; sure: boolean }
  | ({ word: "start"; repository: string; task: string } & StartPicks);

/** `pair` gives a code for one more phone. */
export type PhonesAsk = { word: "phones" | "pair" } | { word: "unpair"; phone: string };

/** What a session starts with, where that isn't as the server's defaults say. */
export type StartPicks = { mode?: PermissionMode | null; model?: string | null; provider?: ProviderId | null };

export type SessionState = "needs-you" | "working" | "done" | "idle" | "ended";

/** What is only on this server in a session's folder; `noRemote` where there is nowhere to push to. */
export type OnlyHere = { commits: number; files: number; noRemote?: true };

export type ServerSession = {
  id: string;
  name: string;
  folder: string;
  /** The repository that `start` gave it a worktree of. */
  repository: string | null;
  /** Where that repository, or the folder's own, is pushed; the folder's repository itself when that is nowhere known. */
  place: { id: string; name: string };
  state: SessionState;
  /** Why it ended, when that was by an error. */
  why: string | null;
  /** Since when it is in that state, in ms since the epoch. */
  since: number;
  /** It stops once its turn is over. */
  stops: boolean;
  /** Null where git couldn't be read. */
  onlyHere: OnlyHere | null;
  /** Which AI provider runs this session; absent from servers older than multi-provider support (defaults to claude). */
  provider?: ProviderId;
  /** Why it hasn't begun on what it was started for; absent once it has. */
  held?: HeldBack;
};

export type ServerStatus = {
  since: number;
  paused: boolean;
  limits: ServerLimits;
  /** You chose them, or kept them as they are. */
  limitsChosen: boolean;
  alerts: ServerAlerts;
  /** Which AI provider new sessions start with on this server. */
  defaultProvider?: ProviderId;
  /** You chose a default provider explicitly. */
  defaultProviderChosen?: boolean;
  /** The repositories whose sessions load its project settings without asking, by name. */
  trusted: string[];
  sessions: ServerSession[];
};

/** A sign-in on the server; `missing` where the tool isn't there, and `failed` where it couldn't say. */
export type Account =
  { state: "in"; as: string | null } | { state: "out" | "missing" } | { state: "failed"; why: string };
/** `commits`: who git says made a commit. */
export const SIGN_INS = ["claude", "antigravity", "github", "azure"] as const;
export type SignIn = (typeof SIGN_INS)[number];
/** `antigravity` is optional on the wire for older servers that predate multi-provider support. */
export type ServerAccounts = Record<"claude" | "github" | "azure" | "commits", Account> & { antigravity?: Account };

export type ServerLook = {
  /** The latest reading of the plan's windows; empty until a session has one. */
  limits: RateLimit[];
  /** The last turn of the open session, once it told it. */
  latest: LatestTurn | null;
  waits: Waits | null;
  repositories: string[];
};

/** `started`: the session that a start gave. `accounts`: only when asked for, since looking takes seconds. */
export type ServerAnswer =
  ({ status: ServerStatus; accounts?: ServerAccounts; look?: ServerLook } & Did) | { error: string };

/** What came of an ask, beside how the server is after it. */
type Did = {
  started?: string;
  /** The name the clone has here. */
  cloned?: string;
  deletes?: Deletes;
  about?: ServerAbout;
  phones?: ServerPhones;
};

/** The phones that may reach the server. Times are in ms since the epoch. */
export type ServerPhones = {
  /** The name their address has, or why they can't reach it. */
  way: { host: string } | { why: string };
  /** What pairs one more now. */
  code: { code: string; until: number } | null;
  phones: { id: string; name: string; pairedAt: number; seenAt: number }[];
  /** A MoonVane is connected from your computer. */
  app: boolean;
};

/** What a phone's page is made from, and does. */
export type PhoneSide = {
  /** As for `reviews`. */
  heard: (id: string, its: { folder: string; msg: HostMsg | undefined } | null) => void;
  /** How all of them are. */
  are: (status: ServerStatus) => void;
  asks: (ask: PhonesAsk) => Promise<ServerPhones>;
  /** Called every minute from ServerControl.eachMinute(). */
  tick?: () => void;
};
/** What that needs of the sessions. */
export type ForPhones = {
  tell: (id: string, msg: MainMsg) => void;
  /** You may be at a computer that shows the same. */
  isShown: () => boolean;
  /** You have the page open on one. */
  seen: () => void;
  /** Which alerts the server sends to paired phones. */
  alerts: () => ServerAlerts;
};

/** What `mine` runs, and the newest there is, or why that isn't known. */
export type ServerVersion = { mine: string; newest: string } | { mine: string; why: string };

/** What takes seconds to find out of the server. `restarts`: how often systemd had to start it again. */
export type ServerAbout = { accounts: ServerAccounts; version: ServerVersion; restarts: number };

/** A repository to take off the server. `left`: what only the server has of it, or had once it is `done`. */
export type Deletes = { repository: string; left: string[]; done: boolean };

const NEW_SESSION = "New session";
/** How often a paused server looks for a session that works again, such as on what waited for its turn. */
const HOLDS_MS = 2_000;
/** How old a session's name and git may be in the view, which looks every other second. */
const SOON_MS = 10_000;
/** How often it looks whether you have been away for too long, and whether the plan has room again. */
const MINUTE_MS = 60_000;
/** What changes within this time is told to MoonVane at once. */
const TELLS_MS = 100;
/** An update that waits asks again well within this time. */
const UPDATE_ASKS_MS = 10_000;
/** What a session that was working hears when you resume. */
const NOT_MOVED =
  "I stopped you to move this session to my computer. That didn't work, so go on here. Look first at what the step you were in has done.";
const MOVES: ReadonlySet<HostMsg["type"]> = new Set(["turn", "idle", "background"]);
const GO_ON = "I paused you, and you can go on now. Look first at what the step you were in has done.";

/** The words that say it all. */
const BARE = ["status", "pause", "resume", "accounts", "about", "hold", "phones", "pair"] as const;

export function askOf(value: unknown): ServerAsk | null {
  const { word, session, asked, given } = isObject(value) ? value : {};
  if (word === "look" && (session === null || typeof session === "string")) return { word, session };
  if (word === "answer" && typeof session === "string" && typeof asked === "string") {
    const answer = givenOf(given);
    return answer && { word, session, asked, given: answer };
  }
  const bare = BARE.find((one) => one === word);
  if (bare) return { word: bare };
  const parsed = typeof word === "string" && Object.hasOwn(ASKS, word) ? ASKS[word] : undefined;
  if (parsed) return parsed(value as Record<string, unknown>);
  return word === "stop" && typeof session === "string" ? { word, session } : null;
}

function reviewAskOf({ session, call, given }: Record<string, unknown>): ServerAsk | null {
  if (typeof session !== "string" || typeof call !== "string" || !Array.isArray(given)) return null;
  return { word: "review", session, call, given };
}

const homeAskOf = ({ session, at }: Record<string, unknown>): ServerAsk | null =>
  typeof session === "string" && typeof at === "number" ? { word: "home", session, at } : null;

const leftOf = ({ session }: Record<string, unknown>): ServerAsk | null =>
  typeof session === "string" ? { word: "left", session } : null;

function signOutOf({ account }: Record<string, unknown>): ServerAsk | null {
  const known = SIGN_INS.find((one) => one === account);
  return known ? { word: "sign-out", account: known } : null;
}

function limitsAskOf({ limits }: Record<string, unknown>): ServerAsk | null {
  const known = limitsIn(limits);
  return known && { word: "limits", limits: known };
}

function alertsAskOf({ alerts }: Record<string, unknown>): ServerAsk | null {
  const known = alertsIn(alerts);
  return known && { word: "alerts", alerts: known };
}

const unpairOf = ({ phone }: Record<string, unknown>): ServerAsk | null =>
  typeof phone === "string" ? { word: "unpair", phone } : null;

function repositoryAskOf({ word, address, repository, sure }: Record<string, unknown>): ServerAsk | null {
  if (word === "clone") return typeof address === "string" ? { word, address } : null;
  return typeof repository === "string" && typeof sure === "boolean" ? { word: "delete", repository, sure } : null;
}

function providerAskOf({ provider }: Record<string, unknown>): ServerAsk | null {
  if (provider === undefined) return { word: "provider" };
  return isProviderId(provider) ? { word: "provider", provider } : null;
}

const forgetOf = ({ repository }: Record<string, unknown>): ServerAsk | null =>
  typeof repository === "string" ? { word: "forget", repository } : null;

function startOf({
  repository,
  task,
  mode = null,
  model = null,
  provider = null,
}: Record<string, unknown>): ServerAsk | null {
  if (typeof repository !== "string" || typeof task !== "string") return null;
  const known = PERMISSION_MODES.find((one) => one === mode) ?? null;
  const chosenProvider = provider === null ? null : isProviderId(provider) ? provider : undefined;
  if (known !== mode || (model !== null && typeof model !== "string") || chosenProvider === undefined) return null;
  return { word: "start", repository, task, mode: known, model, ...(chosenProvider && { provider: chosenProvider }) };
}

/** The words that need more looking at. */
const ASKS: Record<string, (value: Record<string, unknown>) => ServerAsk | null> = {
  review: reviewAskOf,
  home: homeAskOf,
  left: leftOf,
  stays: () => ({ word: "stays" }),
  "sign-out": signOutOf,
  start: startOf,
  unpair: unpairOf,
  limits: limitsAskOf,
  alerts: alertsAskOf,
  provider: providerAskOf,
  clone: repositoryAskOf,
  delete: repositoryAskOf,
  forget: forgetOf,
};

/** Whether a turn of it runs, also while that waits for you, or something it started beside its turns. */
const isAtWork = (said: readonly HostMsg[]): boolean =>
  // A dev server runs until it is stopped, and Claude waits for none.
  said.some((msg) => msg.type === "turn" || (msg.type === "background" && msg.tasks.some(({ server }) => !server)));

/** How a session is doing, by what it said that still holds. */
export function stateOf(said: readonly HostMsg[]): SessionState {
  const has = (holds: (msg: HostMsg) => boolean) => said.some(holds);
  if (has(({ type }) => type === "failed")) return "ended";
  const waits = (msg: HostMsg) =>
    (msg.type === "cards" && msg.cards.length > 0) ||
    (msg.type === "surfaces" && msg.surfaces.length > 0) ||
    (msg.type === "asked" && msg.asked !== null);
  if (has(waits)) return "needs-you";
  if (isAtWork(said)) return "working";
  return has(({ type }) => type === "work-done") ? "done" : "idle";
}

const flagIn = (args: readonly string[], flag: string): string | null => {
  const at = args.indexOf(flag);
  if (at >= 0) return args[at + 1] ?? null;
  return args.find((arg) => arg.startsWith(`${flag}=`))?.slice(flag.length + 1) ?? null;
};

/** A repository's name as `start` takes it, from its folder or from what the trust in it is kept under. */
const nameOf = (place: string) => place.split("/").slice(-2).join("/");

export type ControlOpts = {
  kept: KeptSessions;
  onlyHere: (folder: string) => Promise<OnlyHere>;
  /** Makes a session's own folder, a worktree of `repository`. */
  placeFor: (repository: string, task: string) => Promise<{ cwd: string; repository: string }>;
  placeOf: (folder: string) => ServerSession["place"];
  accounts: () => Promise<ServerAccounts>;
  about: () => Promise<ServerAbout>;
  signOut: (account: SignIn) => Promise<void>;
  repositories: () => ServerRepository[];
  /** Puts the repository at `address` on the server, and gives its name there. */
  clone: (address: string) => Promise<string>;
  /** `working`: the folders of the sessions that run. */
  remove: (ask: { repository: string; sure: boolean }, working: string[]) => Promise<Deletes>;
  /** What changed in the folders of the sessions. `heard` gets each session as it says something, and null once it ended. */
  reviews: {
    heard: (id: string, its: { folder: string; msg: HostMsg | undefined } | null) => void;
    asks: (id: string, call: string, given: unknown[]) => Promise<unknown>;
    /** The server itself stops: keep every session's start on disk and finish any write in flight. */
    stops?: () => Promise<unknown>;
  };
  phones: (sessions: ForPhones) => PhoneSide;
  /** What goes home with a session in `folder`: its work, and its conversation once it has one. */
  pack: (folder: string, conversation: string | null) => Promise<object>;
  /** What Claude Code calls a conversation; null while it has no name. */
  titleOf: (conversation: string, folder: string) => Promise<string | null>;
};

export class ServerControl implements HostControl {
  private readonly started = Date.now();
  private readonly states = new Map<string, { state: SessionState; since: number }>();
  /** Those that were told in this run what they are to do. */
  private readonly told = new Set<string>();
  /** Those of them that haven't begun to work on it yet. */
  private readonly begins = new Set<string>();
  /** When you, a MoonVane or a phone of yours was here last. */
  private seenAt = Date.now();
  /** Those that were told to end, which can take a moment. */
  private readonly ending = new Set<string>();
  /** The start or delete before: each waits for it, so git never does two at once in a clone. */
  private lastTurn: Promise<unknown> = Promise.resolve();
  private holds: ReturnType<typeof setInterval> | undefined;
  /** Until an update that waits has to ask again. */
  private updates: ReturnType<typeof setTimeout> | undefined;
  private readings: RateLimit[] = [];
  private readonly phones: PhoneSide;
  /** Those that the server's own phones have open, and those that MoonVane follows for its phones. */
  private readonly follows = { phones: new Set<string>(), line: new Set<string>() };
  /** The sessions that a view has open, which tell their last turn meanwhile. */
  private readonly open = new Map<string, { latest: LatestTurn | null; closes?: ReturnType<typeof setTimeout> }>();
  /** What each was called last: a conversation that just began has no name yet, and `start` gave it one. */
  private readonly names = new Map<string, string>();
  private readonly leaves = new Leaves({
    pack: (id) => this.packs(id),
    isThere: (id) => this.sessions.all().some((one) => one.id === id),
    works: (id) => this.begins.has(id) || isAtWork(this.saidOf(id)),
    mark: (id) => this.moves.get(id),
    stopsTurn: (id) => this.sessions.tell(id, { type: "stop-turn", beside: true }),
    goesOn: (id) => this.goOn(id, NOT_MOVED),
    ends: (id) => this.end(id),
  });
  /** How often each began, ended or left something running: its state alone stays the same while it waits for you. */
  private readonly moves = new Map<string, number>();
  private readonly read = new Map<string, { at: number; slow: ReturnType<ServerControl["slowOf"]> }>();

  private tells: ReturnType<typeof setTimeout> | undefined;
  private tellsLater: ReturnType<typeof setTimeout> | undefined;
  private lastNews = "";
  /** The news before: what git says can take a while, and an older one must not come last. */
  private telling: Promise<void> = Promise.resolve();

  constructor(
    private readonly sessions: HostSessions,
    private readonly opts: ControlOpts,
  ) {
    this.phones = opts.phones({
      tell: (id, msg) => (msg.type === "follow" ? this.followed(id, msg.on, "phones") : this.sessions.tell(id, msg)),
      isShown: () => this.sessions.isHeard(),
      seen: () => this.seen(),
      alerts: () => this.alerts,
    });
    // All at once: what is kept of one, such as where its reviews start, is dropped once it isn't among those heard of.
    for (const { id, cwd } of opts.kept.all())
      for (const side of [opts.reviews, this.phones]) side.heard(id, { folder: cwd, msg: undefined });
    if (opts.kept.paused) this.pause(opts.kept.away);
    setInterval(() => this.eachMinute(), MINUTE_MS).unref();
  }

  comes(): void {
    this.seen();
    this.lastNews = "";
    this.tellSoon();
  }

  goes(): void {
    this.seen();
    this.leaves.stays();
    for (const id of [...this.follows.line]) this.followed(id, false);
  }

  stops(): Promise<unknown> {
    return this.opts.reviews.stops?.() ?? Promise.resolve();
  }

  /** Does what MoonVane asks. It has the news of it before the answer. */
  async asked(ask: ServerAsk): Promise<AskedOf> {
    try {
      // It is asked every few seconds, and changes nothing that the news has.
      if (ask.word === "review")
        return { started: null, review: await this.opts.reviews.asks(ask.session, ask.call, ask.given) };
      if (ask.word === "home") return { started: null, home: await this.leaves.part(ask.session, ask.at) };
      if (ask.word === "left") {
        await this.leaves.left(ask.session);
        await this.tellNow();
        return { started: null };
      }
      if (ask.word === "stays") {
        this.leaves.stays();
        return { started: null };
      }
      const said = await this.answer(ask);
      if ("error" in said) return said;
      await this.tellNow();
      const { started = null, about, deletes } = said;
      return { started, ...(about && { about }), ...(deletes && { deletes }) };
    } catch (err) {
      return { error: (err as Error).message };
    }
  }

  private tellSoon(): void {
    this.tells ??= setTimeout(() => void this.tellNow(), TELLS_MS).unref();
  }

  /** Tells the MoonVane that is there how all is, if that is news. */
  private tellNow(): Promise<void> {
    clearTimeout(this.tells);
    this.tells = undefined;
    this.telling = this.telling
      .then(async () => {
        const from = Date.now();
        const status = await this.status(SOON_MS);
        const { paused, sessions } = status;
        this.phones.are(status);
        // Its name and what git says may be older than what the session just did, which can be its last for hours.
        if (sessions.some(({ id }) => (this.read.get(id)?.at ?? from) < from))
          this.tellsLater ??= setTimeout(() => {
            this.tellsLater = undefined;
            this.tellSoon();
          }, SOON_MS).unref();
        const news = {
          name: hostname(),
          since: this.started,
          paused,
          sessions,
          limits: status.limits,
          defaultProvider: this.defaultProvider,
          repositories: this.opts.repositories(),
          reviews: true as const,
          homes: true as const,
          trusted: status.trusted,
        };
        const text = JSON.stringify(news);
        if (text !== this.lastNews) this.sessions.news(news);
        this.lastNews = text;
      })
      .catch((err: Error) => {
        process.stderr.write(`moonvane: can't tell MoonVane how the sessions are: ${err.message}\n`);
      });
    return this.telling;
  }

  heard(id: string, msg?: HostMsg): void {
    this.tellSoon();
    if (msg?.type === "rate-limits") this.readsLimits(msg);
    if (msg?.type === "trust") this.remembers(msg);
    const open = this.open.get(id);
    if (msg?.type === "latest" && open) open.latest = msg.turn;
    // Started again, its new process doesn't know that it is looked at.
    if (msg?.type === "ready" && open) this.follow(id);
    const session = this.sessions.all().find((one) => one.id === id);
    const folder = session && this.keptAs(id)?.cwd;
    const its = folder === undefined ? null : { folder, msg };
    for (const side of [this.opts.reviews, this.phones]) side.heard(id, its);
    if (!session) {
      this.forgets(id);
      return;
    }
    if (msg && MOVES.has(msg.type)) this.moves.set(id, (this.moves.get(id) ?? 0) + 1);
    this.stands(id, stateOf(session.said), msg);
    // One that you wrote to before it began has a conversation that doesn't hold its task yet.
    const talks = session.said.some((one) => one.type === "session" && one.id !== null);
    if (talks && this.told.has(id)) this.opts.kept.begun(id);
  }

  private readsLimits({ rateLimits }: Extract<HostMsg, { type: "rate-limits" }>): void {
    // The last is the one it heard now. Its others can be older than what another session heard since.
    const now = rateLimits.at(-1);
    if (now) this.readings = [...this.readings.filter(({ window }) => window !== now.window), now];
  }

  private remembers({ cwd, fingerprint, remember }: Extract<HostMsg, { type: "trust" }>): void {
    if (remember === false) return;
    this.opts.kept.trust(cwd, fingerprint);
    // Later: the card that was answered is still open now, and the session would answer it again.
    queueMicrotask(() => this.tellTrusted());
  }

  /** Has a session that asks the same go on, and each know what holds when it is started again. */
  private tellTrusted(): void {
    for (const { id } of this.sessions.all())
      this.sessions.tell(id, { type: "trusted", folders: this.opts.kept.trusted });
  }

  private forgetTrust(repository: string): void {
    const places = Object.keys(this.opts.kept.trusted).filter((place) => nameOf(place) === repository);
    if (places.length === 0) return;
    for (const place of places) this.opts.kept.forget(place);
    this.tellTrusted();
  }

  private forgets(id: string): void {
    for (const its of [this.states, this.moves, this.told, this.ending, this.begins, this.read, this.names])
      its.delete(id);
    for (const ids of Object.values(this.follows)) ids.delete(id);
    this.tellNext();
  }

  /** Session `id` is in `state` now that it said `msg`. */
  private stands(id: string, state: SessionState, msg: HostMsg | undefined): void {
    if (state !== "idle") this.begins.delete(id);
    const isNew = this.states.get(id)?.state !== state;
    if (isNew) this.states.set(id, { state, since: Date.now() });
    if (isNew || (msg && ["ready", "rate-limits"].includes(msg.type))) this.tellNext();
    if (state !== "working" && this.keptAs(id)?.stops) this.end(id);
  }

  private saidOf(id: string): readonly HostMsg[] {
    return this.sessions.all().find((one) => one.id === id)?.said ?? [];
  }

  /** What goes home with session `id`. Its name is in the news already. */
  private async packs(id: string): Promise<object> {
    const kept = this.keptAs(id);
    if (!kept) throw new Error("That session isn't running.");
    const { cwd, args, first } = kept;
    return {
      ...(await this.opts.pack(cwd, flagIn(args, "--resume"))),
      provider: this.providerOf(args),
      mode: flagIn(args, "--permission-mode"),
      model: flagIn(args, "--model"),
      effort: flagIn(args, "--effort"),
      first: first ?? null,
    };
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
    this.seen();
    if (ask.word === "look") return this.look(ask.session);
    if (ask.word === "review" || ask.word === "home" || ask.word === "left" || ask.word === "stays")
      return { error: "Only MoonVane on your computer does that." };
    if (ask.word === "accounts") return { accounts: await this.opts.accounts(), status: await this.status() };
    const did = await this.does(ask);
    this.tellSoon();
    return { status: await this.status(), ...did };
  }

  private async does(ask: Exclude<ServerAsk, { word: "look" | "review" | "home" | "left" | "stays" }>): Promise<Did> {
    switch (ask.word) {
      case "stop":
        this.stopAfter(ask.session);
        return {};
      case "start":
        return { started: await this.inTurn(() => this.start(ask)) };
      case "clone":
        return { cloned: await this.opts.clone(ask.address) };
      case "delete":
        return { deletes: await this.remove(ask) };
      case "about":
        return { about: await this.opts.about() };
      case "phones":
      case "pair":
      case "unpair":
        return { phones: await this.phones.asks(ask) };
      case "sign-out":
        await this.opts.signOut(ask.account);
        return {};
      case "answer":
        this.give(ask.session, ask.asked, ask.given);
        return {};
      case "pause":
        this.pause();
        return {};
      case "resume":
        this.resume();
        return {};
      case "forget":
        this.forgetTrust(ask.repository);
        return {};
      case "hold":
        this.hold();
        return {};
      case "limits":
        this.opts.kept.limit(ask.limits);
        this.tellNext();
        return {};
      case "alerts":
        this.opts.kept.alert(ask.alerts);
        return {};
      case "provider":
        if (ask.provider) this.opts.kept.setDefaultProvider(ask.provider);
        return {};
      default:
        return {};
    }
  }

  /** One that is stopped while it waits says nothing, so what it holds goes on once it no longer asks. */
  private hold(): void {
    clearTimeout(this.updates);
    this.updates = setTimeout(() => {
      this.updates = undefined;
      this.tellNext();
      this.tellSoon();
    }, UPDATE_ASKS_MS).unref();
  }

  private stopAfter(id: string): void {
    if (!this.sessions.all().some((one) => one.id === id)) throw new Error("That session isn't running.");
    // Said twice, it doesn't wait: what runs beside its turns may never end.
    if (this.keptAs(id)?.stops) this.end(id);
    this.opts.kept.stopsAfter(id);
    this.heard(id);
  }

  /** Deletes a repository when no start is making a worktree of it, and none begins meanwhile. */
  private remove(ask: Extract<ServerAsk, { word: "delete" }>): Promise<Deletes> {
    return this.inTurn(async () => {
      const running = new Set(this.sessions.all().map(({ id }) => id));
      const working = this.opts.kept.all().filter(({ id }) => running.has(id));
      const deletes = await this.opts.remove(
        ask,
        working.map(({ cwd }) => cwd),
      );
      try {
        if (deletes.done) this.forgetTrust(deletes.repository);
      } catch (err) {
        // What is gone with it still has to be said. `trusted` goes on listing it, and `forget` takes it.
        process.stderr.write(`moonvane: ${deletes.repository} is deleted, but: ${(err as Error).message}\n`);
      }
      return deletes;
    });
  }

  private inTurn<T>(does: () => Promise<T>): Promise<T> {
    const turn = this.lastTurn.then(does);
    this.lastTurn = turn.catch(() => undefined);
    return turn;
  }

  private async look(id: string | null): Promise<ServerAnswer> {
    const latest = id === null ? null : this.opens(id);
    const said = id === null ? [] : this.saidOf(id);
    const look = {
      limits: this.readings,
      latest,
      waits: waitsOf(said),
      repositories: this.opts.repositories().map(({ name }) => name),
    };
    return { status: await this.status(SOON_MS), look };
  }

  /** A view shows session `id` for now: its last turn, which it stops telling once nobody looks. */
  private opens(id: string): LatestTurn | null {
    const before = this.open.get(id);
    clearTimeout(before?.closes);
    const open = before ?? { latest: null };
    this.open.set(id, open);
    open.closes = setTimeout(() => {
      this.open.delete(id);
      this.follow(id);
    }, SOON_MS).unref();
    if (!before) this.follow(id);
    return open.latest;
  }

  followed(id: string, on: boolean, by: "phones" | "line" = "line"): void {
    if (on) this.follows[by].add(id);
    else this.follows[by].delete(id);
    this.follow(id);
  }

  /** A session tells its last turn while anyone shows it: one that stops must not end it for the others. */
  private follow(id: string): void {
    const { phones, line } = this.follows;
    this.sessions.tell(id, { type: "follow", on: this.open.has(id) || phones.has(id) || line.has(id) });
  }

  /** Answers what session `id` waits with, when that is still what you saw. */
  private give(id: string, asked: string, given: Given): void {
    const waits = waitsOf(this.saidOf(id));
    if (waits?.id !== asked)
      throw new Error("It no longer waits for that. It was answered elsewhere, or went on without it.");
    if (tooLong(given)) throw new Error(`An answer has at most ${MAX_ANSWER} characters.`);
    const answer = answerTo(waits, given);
    if (!answer) throw new Error("That is no answer to what it asks.");
    this.sessions.tell(id, answer);
  }

  private async start({
    repository,
    task,
    mode,
    model,
    provider,
  }: Extract<ServerAsk, { word: "start" }>): Promise<string> {
    const refuses = () => {
      if (this.opts.kept.paused) throw new Error("The server is paused, so nothing new starts. Resume it first.");
    };
    refuses();
    if (task.trim() === "") throw new Error("Say what the session is to do.");
    const place = await this.opts.placeFor(repository, task);
    // Paused while git made the folder.
    refuses();
    const chosen = provider ?? this.defaultProvider;
    // In one word: it may look like a flag.
    const args = [`--title=${task.trim().split("\n")[0]}`, "--worktree-of", place.repository];
    if (chosen !== "claude") args.push("--provider", chosen);
    if (mode) args.push("--permission-mode", mode);
    if (model) args.push(`--model=${model}`);
    return this.sessions.start({ cwd: place.cwd, args, trusted: JSON.stringify(this.opts.kept.trusted), first: task });
  }

  /** Has a session begin on its task as soon as it can hear, also after a restart that came before the provider had it. */
  private tellFirst(id: string, said: readonly HostMsg[]): void {
    const kept = this.keptAs(id);
    if (
      !kept ||
      kept.first === undefined ||
      this.opts.kept.paused ||
      this.told.has(id) ||
      !said.some(({ type }) => type === "ready")
    )
      return;
    // You wrote to it while it waited, so it works already, and a limit holds only what hasn't begun.
    if (stateOf(said) !== "working" && this.holdsNew(this.providerOf(kept.args)) !== null) return;
    this.told.add(id);
    this.begins.add(id);
    this.sessions.tell(id, { type: "write", id: "first", text: kept.first });
  }

  /** Has those that wait for it begin, in the order they were started, as far as your limits let them. */
  private tellNext(): void {
    for (const { id } of this.opts.kept.all().filter((one) => this.waitsToBegin(one))) {
      const session = this.sessions.all().find((one) => one.id === id);
      if (session) this.tellFirst(id, session.said);
    }
  }

  private waitsToBegin({ id, first }: Kept): boolean {
    return first !== undefined && !this.told.has(id);
  }

  private get limits(): ServerLimits {
    return { ...LIMITS, ...this.opts.kept.limits };
  }

  private get alerts(): ServerAlerts {
    return { ...ALERTS, ...this.opts.kept.alerts };
  }

  private get defaultProvider(): ProviderId {
    return this.opts.kept.defaultProvider ?? "claude";
  }

  private providerOf(args: readonly string[]): ProviderId {
    const raw = flagIn(args, "--provider");
    return isProviderId(raw) ? raw : "claude";
  }

  /** What holds back a session that hasn't begun; null for nothing. Claude's 5-hour plan limit only holds Claude sessions. */
  private holdsNew(provider: ProviderId = "claude"): HeldBack | null {
    if (this.updates) return "update";
    const { atOnce, plan } = this.limits;
    // One that waits for your answer does nothing meanwhile, and a night of waiting must not hold up the others.
    const working = this.sessions.all().filter(({ id, said }) => this.begins.has(id) || stateOf(said) === "working");
    if (atOnce !== null && working.length >= atOnce) return "others";
    if (provider !== "claude") return null;
    return planFullUntil(this.readings, plan, Date.now()) === null ? null : "plan";
  }

  /** You look at the server, so what it paused for want of that goes on. */
  private seen(): void {
    this.seenAt = Date.now();
    if (this.opts.kept.away) this.resume();
  }

  private eachMinute(): void {
    // The plan's limit may be over, which nothing says while no session works.
    this.tellNext();
    this.phones.tick?.();
    if (this.sessions.isHeard()) this.seenAt = Date.now();
    const { hours } = this.limits;
    if (hours === null || this.opts.kept.paused || Date.now() - this.seenAt < hours * 60 * MINUTE_MS) return;
    const works = this.sessions.all().some(({ said }) => stateOf(said) === "working");
    if (!works && !this.opts.kept.all().some((one) => this.waitsToBegin(one))) return;
    process.stderr.write(`moonvane: nobody has looked for ${hours} h, so the sessions are paused until someone does\n`);
    this.pause(true);
  }

  /** Claude stops in each session that works. Paused twice, those of the first time still go on later. */
  private pause(away = false): void {
    this.stopWorking(away);
    clearInterval(this.holds);
    this.holds = setInterval(() => this.stopWorking(this.opts.kept.away), HOLDS_MS).unref();
  }

  private stopWorking(away: boolean): void {
    // One that waits for you does nothing until you answer, and a stop would take its question away.
    const working = this.sessions.all().filter(({ said }) => stateOf(said) === "working");
    const ids = working.map(({ id }) => id);
    const { paused } = this.opts.kept;
    const stopped = new Set([...(paused ?? []), ...ids]);
    if (stopped.size !== paused?.length) this.opts.kept.pause([...stopped], away);
    for (const id of ids) this.sessions.tell(id, { type: "stop-turn", beside: true });
  }

  private resume(): void {
    clearInterval(this.holds);
    const stopped = this.opts.kept.paused ?? [];
    this.opts.kept.pause(null);
    for (const { id } of this.sessions.all()) {
      const kept = this.keptAs(id);
      if (!stopped.includes(id) || (kept && this.waitsToBegin(kept))) continue;
      this.goOn(id, GO_ON);
    }
    this.tellNext();
  }

  private goOn(id: string, text: string): void {
    this.begins.add(id);
    this.sessions.tell(id, { type: "write", id: `resume-${Date.now()}`, text });
  }

  /** `soon`: how many ms old what takes git may be. */
  private async status(soon = 0): Promise<ServerStatus> {
    const running = new Set(this.sessions.all().map(({ id }) => id));
    const kept = this.opts.kept.all().filter(({ id }) => running.has(id));
    return {
      since: this.started,
      paused: this.opts.kept.paused !== null,
      limits: this.limits,
      limitsChosen: this.opts.kept.limits.atOnce !== undefined,
      alerts: this.alerts,
      defaultProvider: this.defaultProvider,
      defaultProviderChosen: this.opts.kept.defaultProvider !== null,
      trusted: [...new Set(Object.keys(this.opts.kept.trusted).map(nameOf))].sort(),
      sessions: await Promise.all(kept.map((spawn) => this.row(spawn, soon))),
    };
  }

  /** What a row has that isn't known here: the name Claude Code gave, and what git says. */
  private async slowOf({
    cwd,
    args,
  }: Kept): Promise<[title: string | null, onlyHere: OnlyHere | null, place: ServerSession["place"]]> {
    const conversation = flagIn(args, "--resume");
    return Promise.all([
      conversation === null ? null : this.opts.titleOf(conversation, cwd),
      this.opts.onlyHere(cwd).catch((err: Error) => {
        process.stderr.write(`moonvane: can't read what is only in ${cwd}: ${err.message}\n`);
        return null;
      }),
      this.placeOf(cwd),
    ]);
  }

  /** One folder that can't be read must not hide the other sessions. */
  private placeOf(cwd: string): ServerSession["place"] {
    try {
      return this.opts.placeOf(cwd);
    } catch (err) {
      process.stderr.write(`moonvane: can't read which repository ${cwd} is: ${(err as Error).message}\n`);
      return { id: cwd, name: basename(cwd) };
    }
  }

  private async row(kept: Kept, soon: number): Promise<ServerSession> {
    const { id, cwd, args } = kept;
    const last = this.read.get(id);
    const slow = last && Date.now() - last.at < soon ? last.slow : this.slowOf(kept);
    if (slow !== last?.slow) this.read.set(id, { at: Date.now(), slow });
    const [title, onlyHere, place] = await slow;
    const { state, since } = this.states.get(id) ?? { state: "idle" as const, since: this.started };
    const before = flagIn(args, "--resume") === null ? undefined : this.names.get(id);
    const name = title ?? flagIn(args, "--title") ?? before ?? NEW_SESSION;
    this.names.set(id, name);
    const said = this.saidOf(id);
    const provider = this.providerOf(args);
    const held = !this.opts.kept.paused && this.waitsToBegin(kept) ? this.holdsNew(provider) : null;
    const why = said.flatMap((msg) => (msg.type === "failed" ? [msg.error] : []))[0] ?? null;
    const of = flagIn(args, "--worktree-of");
    return {
      id,
      name,
      folder: cwd,
      place,
      repository: of && nameOf(of),
      provider,
      // Told what to do, it works, also before it says so: an update would else start the service again under it.
      state: this.begins.has(id) ? "working" : state,
      why,
      since,
      stops: this.keptAs(id)?.stops === true && !this.ending.has(id),
      onlyHere,
      ...(held && { held }),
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
