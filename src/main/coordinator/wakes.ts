// When MoonVane wakes a coordinator, and with what (decision 0076). It holds what happened in the sessions a coordinator
// started and says it in one message, once the coordinator is idle. Between two wakes the coordinator runs nothing. No
// Electron import, so tests drive it directly.

import type { Unpushed } from "@moonvane/azure-devops/protocol";
import { type CardAnswer, type HostMsg, STEERED_FLAG } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { type Ask, summaryOf } from "../../shared/cards.js";
import type { Checked } from "../../shared/test-runs.js";
import type { SessionInfo, Sessions } from "../sessions/sessions.js";
import { checkedWords, lastAnswerOf } from "./coordinator.js";

/** How long the first fact of a wake waits for others to go with it. */
export const WAKE_MS = 60_000;
/** The most facts a wake lists. */
const MOST = 50;
/** Characters of anything a fact quotes. */
const QUOTED = 500;

type WakesDeps = {
  /** Null until main has made them. */
  sessions: () => Pick<Sessions, "list" | "say" | "working" | "claudeSession"> | null;
  /** The name the window shows a session under. */
  nameOf: (id: string) => string;
  /** Whether a card or screen in the session waits for the user. */
  cardWaits: (id: string) => boolean;
  /** The messages of a Claude Code session, as stored on disk. */
  conversation: (claudeSession: string) => Promise<UIMessage[]>;
  /** How the work in a Claude Code session in `cwd` was checked; null when it edited nothing. */
  checked: (claudeSession: string, cwd: string) => Promise<Checked | null>;
  /** What a folder holds that isn't committed or pushed. */
  workLeft: (cwd: string) => Promise<Unpushed>;
  /** Something a fact about session `id` tells couldn't be read; the fact says so too. */
  failed: (id: string, err: unknown) => void;
};

/** Something that happened, for the coordinator to hear of. */
type Fact = {
  at: number;
  /** What the window says of it: `#4220 ended a turn`. */
  headline: string;
  /** What the coordinator reads, on one line; null while part of it is being read. */
  text: string | null;
  /** The first to be summed up when there are too many. */
  turnEnd: boolean;
};

/** What a coordinator hasn't heard yet. */
type Held = {
  facts: Fact[];
  /** How many older ones left `facts` for newer ones. */
  turnEnds: number;
  others: number;
  /** `WAKE_MS` went by since the first. */
  due: boolean;
};

/** What a running session of a coordinator did that no fact tells yet. */
type Seen = {
  /** Claude had something to do since its last turn ended: a `! <cmd>` ends as a turn does. */
  worked: boolean;
  /** Claude said in this turn that the work is finished. */
  done: boolean;
  /** The cards and screens told of that are still open. */
  open: Set<string>;
};

const KINDS: Record<Ask["kind"], string> = {
  approval: "an approval card",
  question: "a question card",
  trust: "a folder trust card",
  compact: "a card",
  proposal: "a proposal",
  screen: "a screen",
  surface: "a screen",
};

/** On one line, so that nothing quoted can pass for a fact of its own. */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);
const quote = (text: string) => `“${cut(oneLine(text), QUOTED)}”`;
const counted = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** `#4220` for `#4220 Dependency upgrade`; the whole name of a session without a work item's number. */
const shortName = (name: string) => /^#\d+/.exec(name)?.[0] ?? cut(oneLine(name), 60);

const linkTo = (id: string, name: string) => `[${oneLine(name).replace(/[[\]\\]/g, "\\$&")}](session:${id})`;

/** `08:58`, with the day when that isn't `now`'s. */
function timeOf(at: number, now: number): string {
  // Swedish writes both as they are wanted here: 2026-12-23 and 08:58.
  const day = (ms: number) => new Date(ms).toLocaleDateString("sv-SE");
  const time = new Date(at).toLocaleTimeString("sv-SE", { timeStyle: "short" });
  return day(at) === day(now) ? time : `${day(at)} ${time}`;
}

function askOf(msg: HostMsg): Ask | null {
  if (msg.type === "card") return msg.card;
  if (msg.type === "screen") return { ...msg.screen, kind: "screen" };
  return msg.type === "surface" ? { ...msg.surface, kind: "surface" } : null;
}

/** What a card asks. An approval's command stays out, as it does in Needs you's Earlier (`summaryOf`). */
function askWords(ask: Ask): string {
  if (ask.kind !== "question") return quote(summaryOf(ask));
  return ask.questions
    .map((q) => `${quote(q.question)} Options: ${q.options.map((o) => quote(o.label)).join(", ")}.`)
    .join(" ");
}

function answerWords(answer: CardAnswer): string {
  if ("decision" in answer) return answer.decision === "deny" ? "denied" : "allowed";
  if ("trusted" in answer) return answer.trusted ? "trusted" : "not trusted";
  if ("compact" in answer) return answer.compact ? "compact" : "hand off";
  if ("start" in answer) return "start";
  return Object.entries(answer.answers)
    .map(([question, picked]) => `${quote(question)} ${quote(picked)}`)
    .join(", ");
}

type Closed = Extract<HostMsg, { type: "card-closed" | "screen-closed" | "surface-closed" }>;

/** The user's answer to what closed; null when it left without one. */
function answerIn(msg: Closed): string | null {
  const { outcome } = msg;
  if (!outcome || "cancelled" in outcome) return null;
  if ("answer" in outcome) return answerWords(outcome.answer);
  if (outcome.status !== "sent") return null;
  const picks = "choices" in outcome ? outcome.choices : outcome.picks;
  return quote(picks.join(", ") || ("action" in outcome && outcome.action) || "sent");
}

/** Claude's last words in the last turn of a stored conversation; null when it said nothing in it. */
function turnAnswerOf(messages: readonly UIMessage[]): string | null {
  const start = messages.findLastIndex((m) => m.role === "user" && !m.metadata?.[STEERED_FLAG]);
  return lastAnswerOf(messages.slice(start + 1));
}

function leftWords({ commits, files }: Unpushed): string {
  const left = [
    ...(commits > 0 ? [`${counted(commits, "commit")} not pushed`] : []),
    ...(files > 0 ? [`${counted(files, "file")} not committed`] : []),
  ];
  return left.join(", ") || "nothing left to commit or push";
}

function wakeText({ facts, turnEnds, others }: Held, now: number): string {
  const earlier = [
    ...(turnEnds > 0 ? [counted(turnEnds, "earlier turn end")] : []),
    ...(others > 0 ? [counted(others, "other earlier fact")] : []),
  ];
  return [
    ...facts.map((f) => `${timeOf(f.at, now)} ${f.text}`),
    ...(earlier.length > 0 ? [`and ${earlier.join(" and ")}`] : []),
  ].join("\n");
}

export class Wakes {
  #deps: WakesDeps;
  /** By the coordinator's id. */
  #held = new Map<string, Held>();
  /** The coordinators whose turn on their last wake hasn't ended. */
  #waking = new Set<string>();
  /** The running sessions of coordinators. */
  #seen = new Map<string, Seen>();

  constructor(deps: WakesDeps) {
    this.#deps = deps;
  }

  /** Whether a coordinator was woken and its turn hasn't ended: nobody asked for that turn, so its end is no news. */
  waking(id: string): boolean {
    return this.#waking.has(id);
  }

  /** A message from a session's host, after the sessions and Needs you took it. */
  heard(id: string, msg: HostMsg): void {
    const session = this.#session(id);
    if (session?.coordinator) this.#heardCoordinator(id, msg);
    else if (session?.startedBy !== undefined) this.#heardSession(session, session.startedBy, msg);
  }

  /** A session's process ended. */
  exited(id: string): void {
    this.#waking.delete(id);
    const session = this.#session(id);
    // One that never ran has nothing to tell: whoever started it heard why.
    if (!this.#seen.delete(id) || session?.startedBy === undefined) return;
    const why = session.error === undefined ? "The person stopped it." : quote(session.error);
    const name = this.#deps.nameOf(id);
    this.#hold(session.startedBy, {
      at: Date.now(),
      headline: `${shortName(name)}'s process ended`,
      text: `${linkTo(id, name)} stopped: its process ended with exit code ${session.exitCode}. ${why}`,
      turnEnd: false,
    });
  }

  #heardCoordinator(id: string, msg: HostMsg): void {
    if (msg.type === "idle") this.#waking.delete(id);
    // What may have been in the way of a wake is gone.
    if (["ready", "idle", "card-closed"].includes(msg.type)) this.#wake(id);
  }

  #heardSession(session: SessionInfo, by: string, msg: HostMsg): void {
    if (msg.type === "ready") this.#seen.set(session.id, { worked: false, done: false, open: new Set() });
    const seen = this.#seen.get(session.id);
    if (!seen) return;
    if (msg.type === "work") {
      seen.worked = true;
      seen.done = false;
    } else if (msg.type === "work-done") seen.done = true;
    else if (msg.type === "idle" && seen.worked) {
      seen.worked = false;
      void this.#turnEnded(session, by, seen.done);
    } else if (msg.type === "sent") {
      this.#note(session, by, "took up your reply", `got a message from the person: ${quote(msg.text)}`);
    } else this.#heardAsk(session, by, seen, msg);
  }

  #heardAsk(session: SessionInfo, by: string, seen: Seen, msg: HostMsg): void {
    const ask = askOf(msg);
    // A surface comes again each time Claude changes it.
    if (ask && !seen.open.has(ask.id)) {
      seen.open.add(ask.id);
      const put = `put up ${KINDS[ask.kind]}`;
      this.#note(session, by, put, `${put} for the person: ${askWords(ask)}`);
    }
    if (msg.type !== "card-closed" && msg.type !== "screen-closed" && msg.type !== "surface-closed") return;
    seen.open.delete(msg.id);
    const answer = answerIn(msg);
    if (answer !== null) this.#note(session, by, "got your answer", `got the person's answer to its card: ${answer}`);
  }

  /** A fact about `session` for coordinator `by`: `what` as the window says it, `text` as the coordinator reads it. */
  #note(session: SessionInfo, by: string, what: string, text: string): void {
    const name = this.#deps.nameOf(session.id);
    this.#hold(by, {
      at: Date.now(),
      headline: `${shortName(name)} ${what}`,
      text: `${linkTo(session.id, name)} ${text}`,
      turnEnd: false,
    });
  }

  /** Its turn ended, with `done` when Claude said the work is finished: what it says and left is read right away. */
  async #turnEnded({ id, cwd }: SessionInfo, by: string, done: boolean): Promise<void> {
    const name = this.#deps.nameOf(id);
    const what = done ? "reported that it is done" : "ended a turn";
    const fact: Fact = { at: Date.now(), headline: `${shortName(name)} ${what}`, text: null, turnEnd: !done };
    this.#hold(by, fact);
    const claude = this.#sessions()?.claudeSession(id) ?? null;
    const read = (of: string, words: Promise<string>) =>
      words.catch((err: unknown) => {
        this.#deps.failed(id, err);
        return `${of} couldn't be read.`;
      });
    const [work, answer] = await Promise.all([
      done ? read("How its work stands", this.#workWords(claude, cwd)) : null,
      read("Its last answer", this.#answerWords(claude)),
    ]);
    const task = this.#session(id)?.task;
    fact.text = [
      `${linkTo(id, name)} ${what}.`,
      ...(work === null ? [] : [work]),
      ...(task === undefined ? [] : [`Its task: ${quote(task)}.`]),
      answer,
    ].join(" ");
    this.#wake(by);
  }

  async #workWords(claude: string | null, cwd: string): Promise<string> {
    const checked = claude === null ? null : await this.#deps.checked(claude, cwd);
    const left = leftWords(await this.#deps.workLeft(cwd));
    return `MoonVane checked: ${checked === null ? "it edited nothing" : checkedWords(checked)}; ${left}.`;
  }

  async #answerWords(claude: string | null): Promise<string> {
    const answer = claude === null ? null : turnAnswerOf(await this.#deps.conversation(claude));
    return answer === null ? "It said nothing in it." : `Its last answer: ${quote(answer)}`;
  }

  #hold(coordinator: string, fact: Fact): void {
    let held = this.#held.get(coordinator);
    if (!held) {
      const first: Held = { facts: [], turnEnds: 0, others: 0, due: false };
      this.#held.set(coordinator, first);
      setTimeout(() => {
        first.due = true;
        this.#wake(coordinator);
      }, WAKE_MS);
      held = first;
    }
    held.facts.push(fact);
    if (held.facts.length <= MOST) return;
    const oldest = held.facts.findIndex((f) => f.turnEnd);
    const [out] = held.facts.splice(Math.max(oldest, 0), 1);
    if (out?.turnEnd) held.turnEnds += 1;
    else held.others += 1;
  }

  /** Says what is held for a coordinator, once it is due and read, and the coordinator could take it at once. */
  #wake(id: string): void {
    const held = this.#held.get(id);
    const [first] = held?.facts ?? [];
    if (!held?.due || !first || held.facts.some((f) => f.text === null)) return;
    const sessions = this.#sessions();
    if (this.#session(id)?.state !== "running" || sessions?.working(id) !== false) return;
    if (this.#waking.has(id) || this.#deps.cardWaits(id)) return;
    const more = held.facts.length - 1 + held.turnEnds + held.others;
    const wake = { at: first.at, headline: first.headline, more };
    if (!sessions.say(id, wakeText(held, Date.now()), { who: "moonvane", label: "wake", wake })) return;
    this.#held.delete(id);
    this.#waking.add(id);
  }

  #session(id: string): SessionInfo | undefined {
    return this.#sessions()
      ?.list()
      .find((s) => s.id === id);
  }

  #sessions() {
    return this.#deps.sessions();
  }
}
