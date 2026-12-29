// A session's conversation with one turn taken out of the middle. The Agent SDK can only cut a conversation's end, so
// this copies the session and takes the turn out of the copy's transcript, which is Claude Code's own format. Whatever
// it doesn't know there stops it, and the session it copied is never written to.

import { createReadStream } from "node:fs";
import { rm, writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { forkSession, type SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import type { RemovedSpan } from "../protocol.js";
import { findTranscript } from "./cwd.js";
import { type Block, blocksOf, INTERRUPTED, storedMessages } from "./history.js";

/** A line of the transcript. One with `parentUuid` stands in the conversation, linked to the one before it. */
type Entry = Record<string, unknown> & {
  type: string;
  uuid?: string;
  parentUuid?: string | null;
  message?: { content?: unknown };
  attachment?: Record<string, unknown>;
  forkedFrom?: { messageUuid?: string };
};

type Call = { id: string; name: string; input: unknown };

/** What was taken out of a conversation. */
export type TakenOut = {
  /** The calls Claude made in it. */
  calls: Call[];
  /**
   * What Claude did when something the turn started reported back, which stands under a later turn: `after` has the
   * messages before it, newest first.
   */
  late: { after: string[]; calls: Call[]; texts: string[] }[];
  /** When each part of it was written. */
  spans: RemovedSpan[];
};

/** Whether the entry is Claude Code's word on something that ran in the background and is done now. */
const REPORT = /^\s*<task-notification\b/;
const REPORT_ON = /<tool-use-id>([^<]*)<\/tool-use-id>/g;
/** Claude Code writes it before a command of its own that you ran, such as `/usage`. */
const CAVEAT = /^\s*<local-command-caveat\b/;
const AGENT_WORDS = /^\s*<agent-message\b/;
const STARTS_AGENTS = new Set(["Agent", "Task"]);

const blocks = (e: Entry): Block[] => blocksOf(e.message?.content);
const wordsOf = (e: Entry): string => {
  const content = e.type === "attachment" ? blocksOf(e.attachment?.prompt) : blocks(e);
  return content.map((b) => (b.type === "text" && typeof b.text === "string" ? b.text : "")).join("\n");
};
const resultsIn = (e: Entry) =>
  e.type === "user" ? blocks(e).flatMap((b) => (b.type === "tool_result" ? [String(b.tool_use_id)] : [])) : [];
const isLinked = (e: Entry | undefined): e is Entry & { uuid: string } =>
  e !== undefined && "parentUuid" in e && typeof e.uuid === "string";
/** Whether it is what you sent while Claude worked, rather than what Claude Code tells of what ran. */
const isYoursMidTurn = (e: Entry) =>
  e.type === "attachment" && e.attachment?.type === "queued_command" && !REPORT.test(wordsOf(e));
const isCaveat = (e: Entry | undefined) => isLinked(e) && e.type === "user" && CAVEAT.test(wordsOf(e));

/** Whether Claude is given something new to go on with here: your words, or a report. */
const opens = (e: Entry) =>
  isLinked(e) &&
  e.type === "user" &&
  e.isMeta !== true &&
  resultsIn(e).length === 0 &&
  !INTERRUPTED.test(wordsOf(e).trim());

async function entriesOf(file: string): Promise<Entry[]> {
  const out: Entry[] = [];
  // In pieces, as a long session's file is large.
  for await (const line of createInterface({ input: createReadStream(file), crlfDelay: Infinity }))
    if (line.trim()) out.push(JSON.parse(line) as Entry);
  return out;
}

/** Which entries the turn from message `id` to just before `next` is, counted in `all`; `next` is null for the last one. */
function rangeOf(all: readonly Entry[], id: string, next: string | null): [number, number] {
  const place = (message: string) => all.findIndex((e) => e.forkedFrom?.messageUuid === message);
  const at = place(id);
  if (at === -1) throw new Error("It isn't in the saved session.");
  const to = next === null ? all.length : place(next);
  if (to <= at) throw new Error("The message after it isn't in the saved session.");
  if (all.findLastIndex((e) => e.subtype === "compact_boundary") > at)
    throw new Error("Claude goes on from a summary that has it, so it would still know what was in it.");
  return [isCaveat(all[at - 1]) ? at - 1 : at, isCaveat(all[to - 1]) ? to - 1 : to];
}

/** Which of `calls` the entry reports on: all, none, or it holds others too, which stay. */
function reportsOn(e: Entry, calls: ReadonlySet<string>): boolean {
  const words = wordsOf(e);
  if (!isLinked(e) || !REPORT.test(words)) return false;
  const on = [...words.matchAll(REPORT_ON)].map((m) => calls.has(m[1] ?? ""));
  if (on.includes(true) && on.includes(false))
    throw new Error("Claude Code reported on something it started together with something else.");
  return on.includes(true);
}

type Message = { type: string; message?: unknown };
const claudes = (part: readonly Message[]) =>
  part
    .filter((m) => m.type === "assistant")
    .flatMap((m) => blocksOf((m.message as { content?: unknown } | undefined)?.content));

/** The calls Claude made in `part`, in order. */
export const callsIn = (part: readonly Message[]): Call[] =>
  claudes(part).flatMap((b) =>
    b.type === "tool_use" ? [{ id: String(b.id), name: String(b.name), input: b.input }] : [],
  );
const textsIn = (part: readonly Entry[]): string[] =>
  claudes(part).flatMap((b) => (b.type === "tool_use" ? [] : [String(b.text ?? b.thinking)]));

/**
 * What goes with the turn, each with where it ends in `all`: the turn itself, then each later report on what it started
 * with Claude's answer to that. A report Claude read in the middle of a later turn goes alone.
 */
function partsOf(all: readonly Entry[], id: string, next: string | null): { part: Entry[]; end: number }[] {
  const [from, to] = rangeOf(all, id, next);
  const out = [{ part: all.slice(from, to), end: to }];
  const calls = callsIn(all.slice(from, to));
  for (const [i, e] of all.entries()) {
    if (i < (out.at(-1)?.end ?? 0)) continue;
    if (AGENT_WORDS.test(wordsOf(e)) && calls.some((c) => STARTS_AGENTS.has(c.name)))
      throw new Error("A subagent wrote to Claude after it, and that can be one it started.");
    if (!reportsOn(e, new Set(calls.map((c) => c.id)))) continue;
    const end = e.type === "user" ? answeredBy(all, i) : i + 1;
    const part = all.slice(i, end);
    out.push({ part, end });
    calls.push(...callsIn(part));
  }
  return out;
}

/** Where Claude's answer to the report at `i` ends. */
function answeredBy(all: readonly Entry[], i: number): number {
  const next = all.findIndex((e, at) => at > i && opens(e));
  const end = next === -1 ? all.length : next;
  if (all.slice(i, end).some(isYoursMidTurn))
    throw new Error("You wrote to Claude later, as it went on with something the turn started.");
  return end;
}

const written = (e: Entry | undefined) => Date.parse(String(e?.timestamp));

/** `all` without the entries in `gone`, each linked to the last one that stays before it. */
function relinked(all: readonly Entry[], gone: ReadonlySet<Entry>): Entry[] {
  const byId = new Map(all.map((e) => [e.uuid, e]));
  const past = (uuid: unknown): unknown => {
    let up = typeof uuid === "string" ? byId.get(uuid) : undefined;
    if (!up || !gone.has(up)) return uuid;
    while (up && gone.has(up)) up = byId.get(up.parentUuid ?? undefined);
    return up?.uuid ?? null;
  };
  return all
    .filter((e) => !gone.has(e))
    .map((e) => ({
      ...e,
      ...("parentUuid" in e && { parentUuid: past(e.parentUuid) as string | null }),
      ...("logicalParentUuid" in e && { logicalParentUuid: past(e.logicalParentUuid) }),
    }));
}

/** Takes the turn out of `all`, a copy's entries. Throws at anything it doesn't know. */
function takeOut(all: readonly Entry[], id: string, next: string | null): { left: Entry[]; out: TakenOut } {
  const parts = partsOf(all, id, next);
  const gone = new Set<Entry>(parts.flatMap(({ part }) => part.filter(isLinked)));
  const calls = parts.flatMap(({ part }) => callsIn(part));
  const ids = new Set(calls.map((c) => c.id));
  if (all.some((e) => resultsIn(e).some((call) => ids.has(call) !== gone.has(e))))
    throw new Error("A tool's result stands in another turn than its call.");
  // A report read in the middle of another turn is no time of this one's.
  const own = parts.filter(({ part }) => part[0]?.type !== "attachment");
  const spans = own.map(({ part, end }) => {
    const after = all.slice(end).find((e) => isLinked(e) && !Number.isNaN(written(e)));
    return { from: written(part.find(isLinked)), to: after ? written(after) : null };
  });
  const late = own.slice(1).map(({ part, end }) => ({
    after: all
      .slice(0, end - part.length)
      .flatMap((e) => (opens(e) && !gone.has(e) ? [e.forkedFrom?.messageUuid ?? ""] : []))
      .reverse(),
    calls: callsIn(part),
    texts: textsIn(part),
  }));
  return { left: relinked(all, gone), out: { calls, late, spans } };
}

/**
 * Copies the session `from` without the turn that begins at the user's message `turn.id` and ends before `turn.next`,
 * null for the last one, and without what Claude heard later from what the turn started. `stored` is all of its
 * messages. `idOf` has the new id of each message that stays, by its old one, and `sessionId` is null when none does.
 * Throws when it can't be sure of the result or `confirm` throws, and leaves no copy then.
 */
export async function withoutTurn(
  from: string,
  turn: { id: string; next: string | null },
  stored: readonly SessionMessage[],
  title: string | null,
  confirm: () => Promise<void>,
): Promise<{ sessionId: string | null; idOf: ReadonlyMap<string, string>; out: TakenOut }> {
  const { sessionId } = await forkSession(from, title ? { title } : {});
  const file = findTranscript(sessionId);
  try {
    const { left, out } = takeOut(await entriesOf(file), turn.id, turn.next);
    await writeFile(file, left.map((e) => `${JSON.stringify(e)}\n`).join(""));
    const idOf = new Map(
      left.flatMap((e): [string, string][] => {
        // A message sent into a turn goes by the id it was sent with, which a copy keeps.
        const sent = e.attachment?.source_uuid;
        if (typeof sent === "string") return [[sent, sent]];
        return e.uuid && e.forkedFrom?.messageUuid ? [[e.forkedFrom.messageUuid, e.uuid]] : [];
      }),
    );
    // As Claude Code itself reads it, everything else has to be there still, in the same order.
    const ours = new Set(idOf.values());
    const reads = (await storedMessages(sessionId)).map((m) => m.uuid).filter((id) => ours.has(id));
    const expected = stored.flatMap((m) => idOf.get(m.uuid) ?? []);
    await confirm();
    if (reads.join() !== expected.join()) throw new Error("Claude Code wouldn't read the rest as it was.");
    // Claude Code can't go on with a session that has no messages.
    if (expected.length === 0) await rm(file);
    return { sessionId: expected.length === 0 ? null : sessionId, idOf, out };
  } catch (err) {
    await rm(file);
    throw err;
  }
}
