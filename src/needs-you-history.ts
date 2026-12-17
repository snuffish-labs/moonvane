// Klådler: Needs you's Earlier list (issue 518). Each question, approval and screen that left the queue, how it
// left and in which session, kept in needs-you-history.json in the profile so it outlives the app. No Electron import,
// so tests use real files.

import { isObject, readJsonFile, writeJsonAtomic } from "@kladler/core/json-file";
import type { CardAnswer, ScreenOutcome } from "@kladler/core/protocol";
import type { Ask, Closing } from "./card-watcher.js";

/** How an ask left the queue: answered, allowed or trusted, denied, cancelled by its session, or left with it. */
export type Outcome = "answered" | "approved" | "denied" | "dismissed" | "expired";

/** One ask that left Needs you, as the Earlier list shows it. */
export type PastAsk = {
  /** The card's or screen's id. */
  id: string;
  kind: Ask["kind"];
  /** What it asked, one line (`summaryOf`): an approval's command is left out. */
  asked: string;
  outcome: Outcome;
  /** The answer in words (an option, "Always", a denial's note), why it was cancelled, or null. */
  said: string | null;
  /** The session's name and folder when the ask left. */
  sessionName: string;
  cwd: string;
  /** The Claude Code session it ran, which opens it again; null when it closed before the session had one. */
  claudeSession: string | null;
  /** When it started waiting and when it left, in ms since the epoch. */
  since: number;
  at: number;
};

/** How long the file keeps an ask, and how many it keeps at most, newest first. */
const KEEP_MS = 30 * 86_400_000;
const KEEP = 300;
/** Characters of an answer kept: enough to recognise it, not a pasted essay. */
const MAX_SAID = 200;

const cut = (s: string) => (s.length > MAX_SAID ? `${s.slice(0, MAX_SAID - 1)}…` : s);

type Resolution = { outcome: Outcome; said: string | null };

/** How a screen left: picked and sent, replaced by a newer one, or cancelled. */
function screenResolution(how: ScreenOutcome): Resolution {
  if (how.status === "sent")
    return { outcome: "answered", said: how.choices.length ? cut(how.choices.join(", ")) : null };
  if (how.status === "superseded") return { outcome: "expired", said: "A newer screen took its place" };
  return { outcome: "dismissed", said: null };
}

/** How a card's answer reads. */
function answerResolution(a: CardAnswer): Resolution {
  if ("decision" in a) {
    if (a.decision === "deny") return { outcome: "denied", said: a.note ? cut(a.note) : null };
    return { outcome: "approved", said: a.decision === "always" ? "Always" : null };
  }
  if ("trusted" in a) return { outcome: a.trusted ? "approved" : "denied", said: null };
  if ("compact" in a) return { outcome: "answered", said: a.compact ? "Compact" : "Hand off" };
  // A one-question card's answer reads alone; several read in order.
  return { outcome: "answered", said: cut(Object.values(a.answers).join(" · ")) };
}

/** How an ask of `kind` left, from what its session said. */
export function resolutionOf(kind: Ask["kind"], how: Closing): Resolution {
  if (how === "ended") return { outcome: "expired", said: "Its session ended" };
  if (how === undefined) return { outcome: "dismissed", said: "Closed in its session" };
  if ("status" in how) return screenResolution(how);
  // A held compact that is cancelled lets the compact go on, so work never stops on it.
  if ("cancelled" in how)
    return kind === "compact"
      ? { outcome: "answered", said: "Compact" }
      : { outcome: "dismissed", said: cut(how.cancelled) };
  return answerResolution(how.answer);
}

const KINDS: readonly unknown[] = ["question", "approval", "trust", "compact", "screen"];
const OUTCOMES: readonly unknown[] = ["answered", "approved", "denied", "dismissed", "expired"];

function pastAskOf(v: unknown): PastAsk | null {
  if (!isObject(v)) return null;
  const { id, kind, asked, outcome, said, sessionName, cwd, claudeSession, since, at } = v;
  const ok =
    typeof id === "string" &&
    KINDS.includes(kind) &&
    typeof asked === "string" &&
    OUTCOMES.includes(outcome) &&
    (said === null || typeof said === "string") &&
    typeof sessionName === "string" &&
    typeof cwd === "string" &&
    (claudeSession === null || typeof claudeSession === "string") &&
    typeof since === "number" &&
    typeof at === "number";
  return ok ? (v as PastAsk) : null;
}

/** Newest first, the last 30 days, at most `KEEP`. */
const kept = (asks: readonly PastAsk[], now: number) =>
  [...asks]
    .sort((a, b) => b.at - a.at)
    .filter((a) => now - a.at < KEEP_MS)
    .slice(0, KEEP);

/**
 * The history file. `load` reads it once at launch (a file that isn't a list of asks throws, naming it); `add` and
 * `learned` change the list in memory and write it in one rename, one write at a time.
 */
export function needsYouHistory(file: string) {
  let asks: PastAsk[] = [];
  /** Asks from this run whose session had no Claude Code session yet, by Klådler's session id. */
  const unopened = new Map<PastAsk, string>();
  let last: Promise<unknown> = Promise.resolve();
  const save = () => {
    const data = asks;
    const run = last.then(() => writeJsonAtomic(file, data));
    last = run.catch(() => undefined);
    return run;
  };
  return {
    async load(now: number): Promise<readonly PastAsk[]> {
      const data = await readJsonFile(file);
      if (data === undefined) return asks;
      const read = Array.isArray(data) ? data.map(pastAskOf) : null;
      if (!read || read.some((a) => a === null)) throw new Error(`${file} is not a list of Needs you's earlier asks`);
      asks = kept(read as PastAsk[], now);
      return asks;
    },
    get list(): readonly PastAsk[] {
      return asks;
    },
    /** Keeps an ask that left; `sessionId` is Klådler's, so `learned` can fill in its Claude Code session. */
    add(ask: PastAsk, sessionId: string, now: number): Promise<void> {
      asks = kept([ask, ...asks], now);
      if (ask.claudeSession === null) unopened.set(ask, sessionId);
      return save();
    },
    /**
     * Session `sessionId` now runs Claude Code session `claudeSession`: its asks from before that (a trust prompt
     * comes first) can open it too. Resolves with whether any changed.
     */
    async learned(sessionId: string, claudeSession: string): Promise<boolean> {
      const mine = [...unopened].filter(([, id]) => id === sessionId).map(([a]) => a);
      if (mine.length === 0) return false;
      for (const a of mine) unopened.delete(a);
      asks = asks.map((a) => (mine.includes(a) ? { ...a, claudeSession } : a));
      await save();
      return true;
    },
  };
}
