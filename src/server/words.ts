// The words of `moonvane --remote-control`, in plain text for a shell or a script.

import { once } from "node:events";
import { connect, type Socket } from "node:net";
import { hostname } from "node:os";
import { text } from "node:stream/consumers";
import { isProviderId, type ProviderId } from "@moonvane/core/protocol";
import {
  type PhonesAsk,
  type ServerAlerts,
  type ServerAnswer,
  type ServerAsk,
  type ServerLimits,
  type ServerPhones,
  type ServerSession,
  type ServerStatus,
  SIGN_INS,
} from "@moonvane/core/server-control";
import { renderUnicodeCompact } from "uqr";
import { HELD_SAYS, LIMIT_SAYS } from "../shared/server-limits.js";

/** Where systemd opens the command's socket. */
export const COMMAND_SOCKET = "/run/moonvane/command";

export const SESSION_MARK = { "needs-you": "●", working: "◆", done: "✓", idle: "○", ended: "✕" } as const;
const SAYS = { "needs-you": "needs you", working: "working", done: "done", idle: "idle", ended: "stopped by an error" };

export const count = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** How long something has been, in its largest unit. */
export function lasted(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "less than a minute";
  if (minutes < 60) return count(minutes, "minute");
  if (minutes < 60 * 24) return count(Math.floor(minutes / 60), "hour");
  return count(Math.floor(minutes / (60 * 24)), "day");
}

export const notPushed = (commits: number) =>
  `${count(commits, "commit")} ${commits === 1 ? "isn't" : "aren't"} pushed`;

/** What is only on this server in a session's folder; null when nothing is. */
export function onlyHereWords({ onlyHere }: Pick<ServerSession, "onlyHere">): string | null {
  if (!onlyHere) return "can't read its git";
  const { commits, files, noRemote } = onlyHere;
  const parts = [
    ...(commits > 0 ? [notPushed(commits)] : []),
    ...(files > 0 ? [`${count(files, "file")} ${files === 1 ? "isn't" : "aren't"} committed`] : []),
    ...(noRemote ? ["no remote to push to"] : []),
  ];
  return parts.length > 0 ? parts.join(", ") : null;
}

function table(rows: string[][]): string[] {
  const wide = rows[0]?.map((_, i) => Math.max(...rows.map((row) => row[i]?.length ?? 0))) ?? [];
  return rows.map((row) =>
    row
      .map((cell, i) => cell.padEnd(wide[i] ?? 0))
      .join("  ")
      .trimEnd(),
  );
}

export const PROVIDER_LABEL: Record<ProviderId, string> = {
  claude: "Claude",
  antigravity: "Antigravity",
};

export function statusText(
  { since, paused, defaultProvider, sessions }: ServerStatus,
  now: number,
  server = hostname(),
): string {
  const rows = sessions.map((session) => {
    const prov = session.provider ?? "claude";
    const tag = prov !== defaultProvider ? ` [${PROVIDER_LABEL[prov]}]` : "";
    return [
      `${SESSION_MARK[session.state]} ${session.id}`,
      `${session.name}${tag}`,
      session.held
        ? HELD_SAYS[session.held].toLowerCase()
        : `${SAYS[session.state]}${session.stops ? ", stops after its turn" : ""}`,
      lasted(now - session.since),
      onlyHereWords(session) ?? "",
    ];
  });
  return [
    `MoonVane on ${server} has run for ${lasted(now - since)}${paused ? ", and is paused" : ""}.`,
    ...(rows.length > 0 ? ["", ...table(rows)] : ["No sessions."]),
    ...sessions.flatMap(({ id, why }) => (why === null ? [] : ["", `${id}: ${why}`])),
  ].join("\n");
}

/** The session that `said` names, by its number or by its name when only one has it. */
export function sessionNamed(said: string, sessions: readonly ServerSession[]): ServerSession {
  const byId = sessions.find(({ id }) => id === said);
  const named = sessions.filter(({ name }) => name.toLowerCase() === said.toLowerCase());
  const [only, other] = byId ? [byId] : named;
  if (!only) throw new Error(`No session is called "${said}". \`moonvane --remote-control status\` lists them.`);
  if (other)
    throw new Error(
      `${named.length} sessions are called "${said}". Give the number: ${named.map((s) => s.id).join(", ")}.`,
    );
  return only;
}

export class NotRunning extends Error {}

/** The host says at once that it heard, so without that it is starting, or it keeps ending. */
const HEARS_MS = 10_000;

/** Comes to the socket that systemd has open there. */
export async function comeTo(socket: string): Promise<Socket> {
  const line = connect(socket);
  try {
    await once(line, "connect");
    return line;
  } catch (err) {
    const { code } = err as NodeJS.ErrnoException;
    if (code === "ENOENT" || code === "ECONNREFUSED") throw new NotRunning("MoonVane doesn't run on this server.");
    if (code === "EACCES") throw new Error("Only the user who set MoonVane up here can do that.");
    throw err;
  }
}

/** Asks the server's host. */
export async function askServer(
  ask: ServerAsk,
  socket: string,
  hearsMs = HEARS_MS,
): Promise<Exclude<ServerAnswer, { error: string }>> {
  const line = await comeTo(socket);
  line.write(`${JSON.stringify(ask)}\n`);
  try {
    await once(line, "readable", { signal: AbortSignal.timeout(hearsMs) });
  } catch (err) {
    line.destroy();
    if ((err as Error).name !== "AbortError") throw err;
    throw new NotRunning("MoonVane doesn't answer on this server. `moonvane --remote-control logs` says why.");
  }
  const said = await text(line);
  if (said.trim() === "") throw new Error("MoonVane stopped before it answered.");
  // Of the same build: the command and the host are installed together.
  const answer = JSON.parse(said) as ServerAnswer;
  if ("error" in answer) throw new Error(answer.error);
  return answer;
}

async function stop(named: string, socket: string): Promise<string> {
  const { status: before } = await askServer({ word: "status" }, socket);
  const session = sessionNamed(named, before.sessions);
  const { id, name } = session;
  const { status } = await askServer({ word: "stop", session: id }, socket);
  const after = status.sessions.find((one) => one.id === id);
  // One that stopped at once is gone from the list.
  const last = after ?? session;
  const left = onlyHereWords(last);
  return [
    after?.stops ? `"${name}" stops once its turn is over. Stop it again to end it now.` : `"${name}" is stopped.`,
    ...(left ? [`Only on this server: ${left}. It stays in ${last.folder}.`] : []),
  ].join("\n");
}

async function start(repository: string, task: string, socket: string, provider?: ProviderId): Promise<string> {
  const { status, started } = await askServer(
    { word: "start", repository, task, ...(provider ? { provider } : {}) },
    socket,
  );
  const session = status.sessions.find(({ id }) => id === started);
  if (!session)
    throw new Error("The session ended as it started. `moonvane --remote-control status` lists the others.");
  return `Session ${session.id} starts on it, in ${session.folder}.`;
}

function parseStart(rest: readonly string[]): { repository: string; task: string; provider?: ProviderId } | null {
  let provider: ProviderId | undefined;
  let at = 0;
  if (rest[0] === "--provider" && rest[1] !== undefined) {
    if (!isProviderId(rest[1])) throw new Error(`It uses claude or antigravity, not ${rest[1]}.`);
    provider = rest[1];
    at = 2;
  } else if (rest[0]?.startsWith("--provider=")) {
    const raw = rest[0].slice("--provider=".length);
    if (!isProviderId(raw)) throw new Error(`It uses claude or antigravity, not ${raw}.`);
    provider = raw;
    at = 1;
  }
  const [repository, ...taskWords] = rest.slice(at);
  if (repository === undefined || taskWords.length === 0) return null;
  return { repository, task: taskWords.join(" "), ...(provider ? { provider } : {}) };
}

async function defaultProviderWord(named: string | undefined, socket: string): Promise<string> {
  if (named === undefined) {
    const { status } = await askServer({ word: "status" }, socket);
    return `New sessions on this server use ${PROVIDER_LABEL[status.defaultProvider]} by default.`;
  }
  if (!isProviderId(named)) throw new Error(`It uses claude or antigravity, not ${named}.`);
  await askServer({ word: "provider", provider: named }, socket);
  return `New sessions on this server use ${PROVIDER_LABEL[named]} by default.`;
}

async function remove(repository: string, sure: boolean, socket: string): Promise<string> {
  const { deletes } = await askServer({ word: "delete", repository, sure }, socket);
  if (!deletes) throw new Error("The server's MoonVane doesn't say what it did.");
  const { repository: name, left, done } = deletes;
  const only = [
    left.length === 0 ? `Nothing of ${name} is only on this server.` : `Only on this server${done ? " it was" : ""}:`,
    ...left.map((line) => `  ${line}`),
  ];
  if (done) return [`${name} is deleted, with its worktrees.`, ...(left.length > 0 ? only : [])].join("\n");
  throw new Error(
    [...only, `Nothing is deleted yet. \`moonvane --remote-control delete ${name} --yes\` does it.`].join("\n"),
  );
}

async function clone(address: string, socket: string): Promise<string> {
  const { cloned } = await askServer({ word: "clone", address }, socket);
  return `${cloned} is on the server. \`moonvane --remote-control start ${cloned} <task>\` starts a session in it.`;
}

async function signOut(named: string, socket: string): Promise<string> {
  const account = SIGN_INS.find((one) => one === named);
  if (!account) throw new Error(`It signs out of ${SIGN_INS.join(", ")}, not of ${named}.`);
  await askServer({ word: "sign-out", account }, socket);
  return `The server is signed out of ${account}.`;
}

export type ServerPhone = ServerPhones["phones"][number];

/** Enough of its id to tell it from your others, and to type. */
export const numberOf = ({ id }: ServerPhone) => id.slice(0, 4);

function phonesText({ way, phones }: ServerPhones, now: number): string {
  const rows = phones.map((phone) => [
    numberOf(phone),
    phone.name,
    `here ${lasted(now - phone.seenAt)} ago`,
    `paired ${lasted(now - phone.pairedAt)} ago`,
  ]);
  if (rows.length === 0) return "No phone is paired. `moonvane --remote-control pair` lets one in.";
  const comes = "host" in way ? `They reach it at https://${way.host}.` : `They can't reach it now. ${way.why}`;
  return [...table(rows), comes].join("\n");
}

export async function askPhones(ask: PhonesAsk, socket: string): Promise<ServerPhones> {
  const { phones } = await askServer(ask, socket);
  if (!phones) throw new Error("The server's MoonVane doesn't say which phones it has.");
  return phones;
}

async function unpair(named: string, socket: string): Promise<string> {
  const { phones } = await askPhones({ word: "phones" }, socket);
  const byNumber = phones.filter((phone) => numberOf(phone) === named);
  const [only, other] = byNumber.length > 0 ? byNumber : phones.filter(({ name }) => name === named);
  if (!only) throw new Error(`No phone is called "${named}". \`moonvane --remote-control phones\` lists them.`);
  if (other) throw new Error(`More than one phone is called "${named}". Give its number instead.`);
  await askPhones({ word: "unpair", phone: only.id }, socket);
  return `"${only.name}" can't reach the server any more.`;
}

/** What pairs a phone, for a terminal. `colors`: it can show a code to scan, which has to be dark on light for a camera. */
export async function pairText(socket: string, colors: boolean): Promise<string> {
  const { way, code } = await askPhones({ word: "pair" }, socket);
  if ("why" in way) throw new Error(way.why);
  if (!code) throw new Error("The server's MoonVane gave no code.");
  const scan = renderUnicodeCompact(`https://${way.host}/#${code.code}`, { border: 2 })
    .split("\n")
    .map((line) => `\x1b[38;5;231;48;5;16m${line}\x1b[0m`);
  return [
    ...(colors
      ? [...scan, "", "Scan it with the iPhone's camera, or open this page there:"]
      : ["Open this page on the iPhone:"]),
    `https://${way.host}`,
    `It asks for a code: ${code.code}. That works once, for two minutes.`,
    "Tailscale has to run on the iPhone too, signed in with the same account as here.",
  ].join("\n");
}

/** What `limits` calls each. */
const LIMITS: Record<string, keyof ServerLimits> = { "at-once": "atOnce", hours: "hours", plan: "plan" };

/** What you typed for the limit `name`: null for none. */
function limitOf(name: string, limit: keyof ServerLimits, to: string): number | null {
  const none = { atOnce: "none", hours: "always", plan: null }[limit];
  if (to === none) return null;
  const number = /^[1-9]\d{0,5}%?$/.test(to) ? Number.parseInt(to, 10) : Number.POSITIVE_INFINITY;
  if (number <= (limit === "plan" ? 100 : 999_999)) return number;
  throw new Error(`${name} takes ${none === null ? "a percentage" : `a number or ${none}`}, not "${to}".`);
}

/** The limits in `at-once 3 hours 8`. */
function limitsOf(words: readonly string[]): Partial<ServerLimits> {
  const limits: Partial<ServerLimits> = {};
  for (let i = 0; i < words.length; i += 2) {
    const [name = "", to = ""] = words.slice(i);
    const limit = Object.hasOwn(LIMITS, name) ? LIMITS[name] : undefined;
    if (!limit) throw new Error(`It limits ${Object.keys(LIMITS).join(", ")}, not ${name}.`);
    const number = limitOf(name, limit, to);
    if (limit !== "plan") limits[limit] = number;
    else if (number !== null) limits.plan = number;
  }
  return limits;
}

/** Each of `limits` in a sentence. */
const limitsText = ({ atOnce, hours, plan }: Partial<ServerLimits>): string =>
  [
    ...(atOnce === undefined ? [] : [LIMIT_SAYS.atOnce(atOnce)]),
    ...(hours === undefined ? [] : [LIMIT_SAYS.hours(hours)]),
    ...(plan === undefined ? [] : [LIMIT_SAYS.plan(plan)]),
  ].join("\n");

async function limit(words: readonly string[], socket: string): Promise<string> {
  const limits = limitsOf(words);
  const { status } = await askServer({ word: "limits", limits }, socket);
  return limitsText(words.length > 0 ? limits : status.limits);
}

const ALERT_NAMES: readonly (keyof ServerAlerts)[] = ["sessions", "server"];

function alertsOf(words: readonly string[]): Partial<ServerAlerts> {
  const alerts: Partial<ServerAlerts> = {};
  for (let i = 0; i < words.length; i += 2) {
    const [name = "", to = ""] = words.slice(i);
    const kind = ALERT_NAMES.find((one) => one === name);
    if (!kind) throw new Error(`It alerts on ${ALERT_NAMES.join(", ")}, not ${name}.`);
    if (to !== "on" && to !== "off") throw new Error(`${name} takes on or off, not "${to}".`);
    alerts[kind] = to === "on";
  }
  return alerts;
}

const alertsText = ({ sessions, server }: Partial<ServerAlerts>): string =>
  [
    ...(sessions === undefined ? [] : [`Your phone ${sessions ? "hears" : "doesn't hear"} when a session needs you.`]),
    ...(server === undefined ? [] : [`Your phone ${server ? "hears" : "doesn't hear"} when the server needs you.`]),
  ].join("\n");

async function alert(words: readonly string[], socket: string): Promise<string> {
  const alerts = alertsOf(words);
  const { status } = await askServer({ word: "alerts", alerts }, socket);
  return alertsText(words.length > 0 ? alerts : status.alerts);
}

const trustedText = ({ trusted }: ServerStatus): string =>
  trusted.length === 0
    ? "No repository is trusted. Remember on the card that asks about its settings does that."
    : ["New sessions load these repositories' settings without asking, until they change:", ...trusted].join("\n");

async function forget(named: string, socket: string): Promise<string> {
  const { status } = await askServer({ word: "status" }, socket);
  const isNamed = (name = "") => name.toLowerCase() === named.toLowerCase();
  const isExact = status.trusted.includes(named);
  const all = status.trusted.filter((one) => (isExact ? one === named : isNamed(one) || isNamed(one.split("/")[1])));
  const [only, other] = all;
  if (!only) throw new Error(`${named} isn't trusted. \`moonvane --remote-control trusted\` lists those that are.`);
  if (other) throw new Error(`${all.length} trusted repositories are called ${named}: ${all.join(", ")}.`);
  await askServer({ word: "forget", repository: only }, socket);
  return `New sessions in ${only} ask again before they load its settings.`;
}

/** The words that take one thing. */
const OF_ONE: Record<string, (named: string, socket: string) => Promise<string>> = {
  ...{ stop, clone, unpair, forget },
  "sign-out": signOut,
  delete: (named, socket) => remove(named, false, socket),
};

const NO_ARG: Record<string, (socket: string) => Promise<string>> = {
  phones: async (socket) => phonesText(await askPhones({ word: "phones" }, socket), Date.now()),
  status: async (socket) => statusText((await askServer({ word: "status" }, socket)).status, Date.now()),
  trusted: async (socket) => trustedText((await askServer({ word: "status" }, socket)).status),
  pause: async (socket) => {
    await askServer({ word: "pause" }, socket);
    return "Sessions that worked are stopped, and no new one starts. `moonvane --remote-control resume` goes on.";
  },
  resume: async (socket) => {
    await askServer({ word: "resume" }, socket);
    return "The sessions that worked go on.";
  },
};

/** What the word `words[0]` prints. Null when there is no such word, or it takes something else. */
export async function wordText(words: readonly string[], socket: string): Promise<string | null> {
  const [word = "", named, ...more] = words;
  const ofOne = Object.hasOwn(OF_ONE, word) && OF_ONE[word];
  if (ofOne && named !== undefined && more.length === 0) return ofOne(named, socket);
  if (word === "limits") return limit(words.slice(1), socket);
  if (word === "alerts") return alert(words.slice(1), socket);
  if (word === "provider" && more.length === 0) return defaultProviderWord(named, socket);
  // Its words may come in one or in several, as you would type them.
  if (word === "start") {
    const parsed = parseStart(words.slice(1));
    return parsed ? start(parsed.repository, parsed.task, socket, parsed.provider) : null;
  }
  if (word === "delete" && named !== undefined && more.join(" ") === "--yes") return remove(named, true, socket);
  const noArg = named === undefined && Object.hasOwn(NO_ARG, word) && NO_ARG[word];
  return noArg ? noArg(socket) : null;
}
