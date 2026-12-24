// What a paired phone lists (decision 1651, plan PH3): rows in words, made here, so a phone gets no more than it shows.

import type { Doing } from "@moonvane/core/protocol";
import { aboutOf, asksYou, counted, type Entry, wordsOf } from "../../shared/cards.js";
import type { PhoneList, PhoneRow } from "../../shared/phone.js";
import type { SessionInfo } from "../sessions/sessions.js";

type Sources = {
  /** What Needs you lists, in its order. */
  entries: readonly Entry[];
  sessions: readonly SessionInfo[];
  nameOf: (id: string) => string;
  working: (id: string) => boolean;
  doing: ReadonlyMap<string, Doing>;
};

/** An entry's line: an approval's says what it would run, as you decide by that. */
const lineOf = (entry: ReturnType<typeof counted>[number]) =>
  entry.card.kind === "approval" ? `Approve ${wordsOf(entry).menu}` : wordsOf(entry).row;

/** What Claude does now, in its own words where it gave some; MoonVane's own tools have names that say nothing here. */
function doingWords(call: Doing | undefined): string {
  if (!call || /^mcp__(moonvane|kladler)/.test(call.name)) return "Working";
  return call.description ?? `Running ${call.name.replace(/^mcp__.+?__/, "")}`;
}

function doneWords({ checked }: SessionInfo): string {
  if (!checked) return "Done";
  if (checked.tests === "none") return "Done, no test run since the last edit";
  return checked.tests === "failed" ? "Done, the last test run failed" : "Done, tests ran";
}

/** A session's ring and line, as its row in the sidebar has them. */
function stateOf(s: SessionInfo, { working, doing }: Sources): Pick<PhoneRow, "ring" | "line"> {
  if (s.state === "stopped" || s.stoppedAt !== undefined) return { ring: "idle", line: "Stopped" };
  if (s.state === "queued") return { ring: "idle", line: "Queued" };
  if (s.state === "starting") return { ring: "idle", line: "Starting" };
  if (s.readingPush || working(s.id)) return { ring: "working", line: doingWords(doing.get(s.id)) };
  if (asksYou(s)) return { ring: "waiting", line: "Asked you" };
  return s.done ? { ring: "done", line: doneWords(s) } : { ring: "idle", line: "Idle" };
}

export function phoneListOf(from: Sources): Omit<PhoneList, "computer"> {
  const waiting = counted(from.entries);
  const above = new Set(waiting.flatMap((e) => ("sessionId" in e ? e.sessionId : "push" in e ? e.push.sessionId : [])));
  return {
    waiting: waiting.map((e) => ({
      id: e.card.id,
      name: aboutOf(e, from.nameOf),
      line: lineOf(e),
      ring: "waiting",
      at: e.since,
    })),
    sessions: from.sessions
      .filter((s) => !above.has(s.id))
      .map((s) => ({ id: s.id, name: from.nameOf(s.id), ...stateOf(s, from), at: s.activeAt ?? s.startedAt }))
      .sort((a, b) => b.at - a.at),
  };
}
