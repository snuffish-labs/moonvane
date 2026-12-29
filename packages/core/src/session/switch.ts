// What a session switch starts (fork, new, rewind, resume): pure rules, decided before the running agent stops.
import type { UIMessage } from "@tanstack/ai";

/** Where a switch goes. */
export type SwitchTarget =
  | { kind: "fork"; sessionId: string }
  | { kind: "new" }
  /** Continue this session cut just before one of the user's messages; `before` is the chat up to there. */
  | {
      kind: "rewind";
      sessionId: string;
      messageId: string;
      fromEnd: number;
      text: string;
      before: UIMessage[];
      /** What went back in the folder with it, by name. */
      files: readonly string[];
    }
  /** Start Claude Code again on the same session, in place (after it stopped); `before` is the chat so far. */
  | { kind: "resume"; sessionId: string; before: UIMessage[] };

/** One Claude Code session to start: where, from what, and the folder's trust answer. */
export type LaunchSpec = {
  cwd: string;
  forkOf: string | null;
  resume?: { id: string; fork: boolean } | null;
  resumeAt?: string | null;
  trusted: boolean;
  brief: string | null;
};

/** What a switch needs to know about the running session, read before deciding. */
export type SwitchFacts = {
  here: string;
  current: string | null;
  lockedId: string | null;
  runningTrusted: boolean;
  trustOf: (cwd: string) => boolean | undefined;
  rewindAt?: string | null;
  fork?: { cwd: string; exists: boolean; history: UIMessage[] };
};

/** The session a switch starts. */
export type NextSession = {
  cwd: string;
  forkOf: string | null;
  resume?: { id: string; fork: false };
  resumeAt?: string | null;
  /** null: ask the user. */
  trusted: boolean | null;
  history: UIMessage[];
  /** `keep`: the current lock stays (the same conversation). Otherwise the lock moves to `on`; null holds none. */
  lock: "keep" | { on: string | null };
  /** Absent: the new-session notice, which depends on the trust answer. */
  notice?: string;
  /** The session Back returns to from now on; absent keeps it. */
  origin?: string;
};

const short = (id: string) => id.slice(0, 8);

/** A user message as the notice names it: a click or reply on a surface is stored as DSL the user never wrote. */
function named(text: string): string {
  if (/^(surface-event|reply) "/.test(text)) return "your answer on a surface";
  if (!text) return "your image";
  return `“${text.length > 60 ? `${text.slice(0, 60)}…` : text}”`;
}

type Target<K extends SwitchTarget["kind"]> = Extract<SwitchTarget, { kind: K }>;

// The same session again, in place: hold its lock (this run may hold it already).
const resumeNext = (target: Target<"resume">, f: SwitchFacts): NextSession => ({
  cwd: f.here,
  forkOf: null,
  resume: { id: target.sessionId, fork: false },
  trusted: f.runningTrusted,
  history: target.before,
  lock: f.lockedId === target.sessionId ? "keep" : { on: target.sessionId },
  notice: `Resumed session ${short(target.sessionId)} in place.`,
});

const LIST = new Intl.ListFormat("en", { type: "conjunction" });

/** The files that went back, the first ones by name. */
function putBack(files: readonly string[]): string {
  if (files.length === 0) return "";
  const named = files.length > 4 ? [...files.slice(0, 3), `${files.length - 3} more`] : files;
  return `, and put back ${LIST.format(named)}`;
}

function rewindNext(target: Target<"rewind">, f: SwitchFacts): NextSession {
  const at = f.rewindAt ?? null;
  return {
    cwd: f.here,
    // Nothing before the first message: a fresh session in the same folder.
    forkOf: at ? target.sessionId : null,
    resumeAt: at,
    trusted: f.runningTrusted,
    history: target.before,
    lock: "keep",
    notice: `Rewound to before ${named(target.text)}${putBack(target.files)}. The conversation after it stays in session ${short(target.sessionId)} (History).`,
  };
}

function forkNext(target: Target<"fork">, f: SwitchFacts): NextSession {
  if (target.sessionId === f.current) throw new Error("That is the session you are in.");
  if (!f.fork?.exists) throw new Error(`That session's folder no longer exists: ${f.fork?.cwd ?? "unknown"}`);
  return {
    cwd: f.fork.cwd,
    forkOf: target.sessionId,
    trusted: f.trustOf(f.fork.cwd) ?? null,
    history: f.fork.history,
    lock: { on: target.sessionId },
    notice: `Continuing session ${short(target.sessionId)} as a copy. Its original transcript is left as it was.`,
    origin: target.sessionId,
  };
}

/** What each kind of switch starts. Throws when the switch cannot happen. */
export function nextSession(target: SwitchTarget, f: SwitchFacts): NextSession {
  switch (target.kind) {
    case "resume":
      return resumeNext(target, f);
    case "rewind":
      return rewindNext(target, f);
    case "fork":
      return forkNext(target, f);
    case "new":
      return { cwd: f.here, forkOf: null, trusted: f.trustOf(f.here) ?? null, history: [], lock: { on: null } };
  }
}
