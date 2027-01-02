// What MoonVane and its session host say to each other over the host's socket: one JSON text to a line. The host is a
// process of its own, so Electron's message ports don't reach it: a line says which session or tab it is for instead.

import type { Duplex } from "node:stream";
import { type HostMsg, hostMsgOf, isProviderId, type ProviderId } from "../protocol.js";
import {
  type Account,
  askOf,
  type Deletes,
  type ServerAbout,
  type ServerAsk,
  type ServerSession,
  type SessionState,
} from "./server-control.js";
import type { HomePart } from "./server-home.js";
import { HELD_BACK, limitsIn, type ServerLimits } from "./server-limits.js";

/**
 * Which messages the two know. A host can outlive the build it came from, so raise this when a build can no longer read
 * what the one before it says, or be read by it: the sessions left in that host are then cut off, as by a quit.
 */
export const SPEAKS = 1;

/** A session that a host runs already as MoonVane comes to it, and what it has said that still holds. */
export type Standing = { id: string; said: HostMsg[] };

/** A repository on the server, by its name there. `place`: the id of where it is pushed, as a session's place has. */
export type ServerRepository = { name: string; place: string };

/**
 * `name`: what the server calls itself. `since`: when its host started. `repositories` is absent from one that is too old
 * to start a session for you, `since` from one that can't be asked about itself, `reviews` from one that can't be asked
 * what its sessions changed, `homes` from one that can't let a session go home, `limits` from one that has none, and
 * `trusted` from one that keeps no trust.
 */
export type ServerNews = {
  name: string;
  since?: number;
  paused: boolean;
  sessions: ServerSession[];
  repositories?: ServerRepository[];
  reviews?: true;
  homes?: true;
  limits?: ServerLimits;
  /** Which provider new sessions on this server use when none is picked. */
  defaultProvider?: ProviderId;
  /** The repositories whose settings load without asking, by name. */
  trusted?: string[];
};

/** `started`: the session that a start gave, null for any other word. The news that has it came before. */
export type Asked = {
  started: string | null;
  about?: ServerAbout;
  deletes?: Deletes;
  review?: unknown;
  home?: HomePart;
};
export type AskedOf = Asked | { error: string };

/** What the two say about the host itself. */
export type HostWord =
  /** The host's first word to a MoonVane that comes. */
  | { type: "hello"; speaks: number; sessions: Standing[] }
  /** MoonVane hears from now on: the host says what it kept since the MoonVane before this one left. */
  | { type: "here" }
  /** MoonVane is about to quit for a new build: the host is to wait for that, with its sessions. */
  | { type: "leave" }
  /** The host waits. What its sessions say from here on is for the next one. */
  | { type: "left" }
  /** Another MoonVane came to the server, which has one at a time: this one is to leave it to that. */
  | { type: "taken" }
  /** How a server and its sessions are: once MoonVane hears, and at each change. */
  | ({ type: "server" } & ServerNews)
  /** MoonVane asks what the server's own command does. Only of a server that said which repositories it has. */
  | { type: "ask"; nth: number; ask: ServerAsk }
  /** The answer to the ask with the same `nth`. */
  | { type: "answer"; nth: number; answer: AskedOf }
  /** The host is to stop its sessions and end. A line that breaks without it is a MoonVane that crashed. */
  | { type: "end" };

export type HostLine =
  | { to: "host"; word: HostWord }
  /** The pool's own: `PoolMainMsg` one way, `PoolHostMsg` the other. */
  | { to: "pool"; msg: unknown }
  /** What went over the session's port: `MainMsg` one way, `HostMsg` the other. */
  | { to: "session"; id: string; msg: unknown }
  /** What the window and the session write to each other. */
  | { to: "tab"; id: string; tab: number; text: string }
  | { to: "tab-opens" | "tab-closes"; id: string; tab: number };

export const END: HostLine = { to: "host", word: { type: "end" } };

const recordOf = (value: unknown) =>
  (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;

/** A session's messages, without those that this build doesn't know. */
function standingOf(value: unknown): Standing | null {
  const { id, said } = recordOf(value);
  if (typeof id !== "string" || !Array.isArray(said)) return null;
  return { id, said: said.flatMap((msg) => hostMsgOf(msg) ?? []) };
}

const STATES: readonly SessionState[] = ["needs-you", "working", "done", "idle", "ended"];

/** What a server says of one of its sessions, checked for what this side uses. */
function isServerSession(value: unknown): value is ServerSession {
  const { id, name, folder, repository, place, state, since, onlyHere, held, provider } = recordOf(value);
  const { commits, files } = recordOf(onlyHere);
  const { id: placeId, name: placeName } = recordOf(place);
  return (
    [id, name, folder, placeId, placeName].every((one) => typeof one === "string") &&
    (repository === null || typeof repository === "string") &&
    STATES.some((one) => one === state) &&
    typeof since === "number" &&
    (held === undefined || HELD_BACK.some((one) => one === held)) &&
    (provider === undefined || isProviderId(provider)) &&
    (onlyHere === null || (typeof commits === "number" && typeof files === "number"))
  );
}

function isServerRepository(value: unknown): value is ServerRepository {
  const { name, place } = recordOf(value);
  return typeof name === "string" && typeof place === "string";
}

/** All of them; null from a server that has none. */
function allLimitsIn(value: unknown): ServerLimits | null {
  const { atOnce, hours, plan } = limitsIn(value) ?? {};
  return atOnce === undefined || hours === undefined || plan === undefined ? null : { atOnce, hours, plan };
}

function newsOf(news: Record<string, unknown>): ServerNews | null {
  const { name, since, paused, sessions, repositories, reviews, trusted } = news;
  if (typeof name !== "string" || typeof paused !== "boolean" || !Array.isArray(sessions)) return null;
  if (!sessions.every(isServerSession)) return null;
  if (repositories === undefined) return { name, paused, sessions };
  const limits = allLimitsIn(news.limits);
  const newer = {
    ...(typeof since === "number" && { since }),
    ...(reviews === true && { reviews: true as const }),
    ...(news.homes === true && { homes: true as const }),
    ...(limits && { limits }),
    ...(isProviderId(news.defaultProvider) && { defaultProvider: news.defaultProvider }),
    ...(Array.isArray(trusted) && { trusted: trusted.filter((one) => typeof one === "string") }),
  };
  if (!Array.isArray(repositories) || !repositories.every(isServerRepository)) return null;
  return { name, ...newer, paused, sessions, repositories };
}

const ACCOUNT_STATES = ["in", "out", "missing", "failed"];
const REQUIRED_ACCOUNTS = ["claude", "github", "azure", "commits"] as const;
const isAccount = (value: unknown): value is Account => ACCOUNT_STATES.includes(String(recordOf(value).state));

function aboutOf(value: unknown): ServerAbout | null {
  const { accounts, version, restarts } = recordOf(value);
  const { mine, newest, why } = recordOf(version);
  const acc = recordOf(accounts);
  const agy = acc.antigravity;
  if (
    !REQUIRED_ACCOUNTS.every((one) => isAccount(acc[one])) ||
    (agy !== undefined && !isAccount(agy)) ||
    typeof mine !== "string" ||
    typeof (newest ?? why) !== "string" ||
    typeof restarts !== "number"
  )
    return null;
  return {
    accounts: {
      claude: acc.claude as Account,
      antigravity: agy ? (agy as Account) : { state: "missing" },
      github: acc.github as Account,
      azure: acc.azure as Account,
      commits: acc.commits as Account,
    },
    version: version as ServerAbout["version"],
    restarts,
  };
}

function isDeletes(value: unknown): value is Deletes {
  const { repository, left, done } = recordOf(value);
  return typeof repository === "string" && Array.isArray(left) && typeof done === "boolean";
}

function isHomePart(value: unknown): value is HomePart {
  const { part, size } = recordOf(value);
  return typeof part === "string" && typeof size === "number";
}

function askedOf(value: unknown): AskedOf | null {
  const { started, about, deletes, review, home, error } = recordOf(value);
  if (typeof error === "string") return { error };
  if (started !== null && typeof started !== "string") return null;
  const parsedAbout = aboutOf(about);
  return {
    started,
    ...(parsedAbout && { about: parsedAbout }),
    ...(isDeletes(deletes) && { deletes }),
    ...(review !== undefined && { review }),
    ...(isHomePart(home) && { home }),
  };
}

function askWordOf({ type, nth, ask, answer }: Record<string, unknown>): HostWord | null {
  if (typeof nth !== "number") return null;
  if (type === "ask") {
    const asked = askOf(ask);
    return asked && { type, nth, ask: asked };
  }
  const said = askedOf(answer);
  return said && { type: "answer", nth, answer: said };
}

function hostWordOf(value: unknown): HostWord | null {
  const { type, speaks, sessions } = recordOf(value);
  if (type === "server") {
    const news = newsOf(recordOf(value));
    return news && { type, ...news };
  }
  if (type === "ask" || type === "answer") return askWordOf(recordOf(value));
  if (type === "here" || type === "leave" || type === "left" || type === "taken" || type === "end") return { type };
  if (type !== "hello" || typeof speaks !== "number" || !Array.isArray(sessions)) return null;
  return { type, speaks, sessions: sessions.flatMap((one) => standingOf(one) ?? []) };
}

/** A line, checked where it enters; the message in it is checked by whoever it is for. */
function hostLineOf(text: string): HostLine {
  const { to, id, tab, msg, text: said, word } = recordOf(JSON.parse(text));
  const about = to === "host" ? hostWordOf(word) : null;
  if (about) return { to: "host", word: about };
  if (to === "pool") return { to, msg };
  if (to === "session" && typeof id === "string") return { to, id, msg };
  if (typeof id === "string" && typeof tab === "number") {
    if (to === "tab" && typeof said === "string") return { to, id, tab, text: said };
    if (to === "tab-opens" || to === "tab-closes") return { to, id, tab };
  }
  throw new Error(`Not a message between MoonVane and its session host: ${text.slice(0, 200)}`);
}

/**
 * Hears the lines that come in on `stream`, and says one. A line that can't be read ends the stream with an error, and
 * the sessions with it: both ends hear `end`.
 */
export function hostLines(stream: Duplex, hear: (line: HostLine) => void): (line: HostLine) => void {
  let started: Buffer[] = [];
  const say = (line: HostLine) => {
    if (stream.writable) stream.write(`${JSON.stringify(line)}\n`);
  };
  // Not `readline`: it also ends a line at U+2028 and U+2029, which JSON leaves as they are.
  stream.on("data", (chunk: Buffer) => {
    let from = 0;
    for (let end = chunk.indexOf(10); end !== -1; end = chunk.indexOf(10, from)) {
      const text = Buffer.concat([...started, chunk.subarray(from, end)]).toString();
      started = [];
      from = end + 1;
      let line: HostLine;
      try {
        line = hostLineOf(text);
      } catch (err) {
        say(END);
        hear(END);
        stream.destroy(err as Error);
        return;
      }
      try {
        hear(line);
      } catch (err) {
        // It is about this message: the ones after it are still heard.
        queueMicrotask(() => {
          throw err;
        });
      }
    }
    if (from < chunk.length) started.push(chunk.subarray(from));
  });
  return say;
}
