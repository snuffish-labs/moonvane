// The words of `moonvane --remote-control`, in plain text for a shell or a script.

import { once } from "node:events";
import { connect, type Socket } from "node:net";
import { hostname } from "node:os";
import { text } from "node:stream/consumers";
import {
  type ServerAnswer,
  type ServerAsk,
  type ServerSession,
  type ServerStatus,
  SIGN_INS,
} from "@moonvane/core/server-control";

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

export function statusText({ since, paused, sessions }: ServerStatus, now: number, server = hostname()): string {
  const rows = sessions.map((session) => [
    `${SESSION_MARK[session.state]} ${session.id}`,
    session.name,
    `${SAYS[session.state]}${session.stops ? ", stops after its turn" : ""}`,
    lasted(now - session.since),
    onlyHereWords(session) ?? "",
  ]);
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

async function start(repository: string, task: string, socket: string): Promise<string> {
  const { status, started } = await askServer({ word: "start", repository, task }, socket);
  const session = status.sessions.find(({ id }) => id === started);
  if (!session)
    throw new Error("The session ended as it started. `moonvane --remote-control status` lists the others.");
  return `Session ${session.id} starts on it, in ${session.folder}.`;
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

/** The words that take one thing. */
const OF_ONE: Record<string, (named: string, socket: string) => Promise<string>> = {
  ...{ stop, clone },
  "sign-out": signOut,
  delete: (named, socket) => remove(named, false, socket),
};

/** What the word `words[0]` prints. Null when there is no such word, or it takes something else. */
export async function wordText(words: readonly string[], socket: string): Promise<string | null> {
  const [word = "", named, ...more] = words;
  const ofOne = Object.hasOwn(OF_ONE, word) && OF_ONE[word];
  if (ofOne && named !== undefined && more.length === 0) return ofOne(named, socket);
  // Its words may come in one or in several, as you would type them.
  if (word === "start" && named !== undefined && more.length > 0) return start(named, more.join(" "), socket);
  if (word === "delete" && named !== undefined && more.join(" ") === "--yes") return remove(named, true, socket);
  if (named !== undefined) return null;
  if (word === "status") return statusText((await askServer({ word }, socket)).status, Date.now());
  if (word === "pause") {
    await askServer({ word }, socket);
    return "Claude is stopped in the sessions that worked, and no new one starts. `moonvane --remote-control resume` goes on.";
  }
  if (word === "resume") {
    await askServer({ word }, socket);
    return "The sessions that worked go on.";
  }
  return null;
}
