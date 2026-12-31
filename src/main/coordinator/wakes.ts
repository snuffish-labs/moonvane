// When MoonVane wakes a coordinator, and with what (decision 0077). It holds what happened in the sessions a coordinator
// started and says it in one message, once the coordinator is idle. Between two wakes the coordinator runs nothing. No
// Electron import, so tests drive it directly.

import type { TurnCall } from "@moonvane/core/history";
import { isObject } from "@moonvane/core/json-file";
import {
  type CardAnswer,
  type HostMsg,
  type Report,
  type SaidBy,
  STEERED_FLAG,
  TURN_FLAG,
  type TurnInfo,
} from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { type Ask, type PlanNeed, summaryOf } from "../../shared/cards.js";
import {
  A_SCREEN,
  ENDED,
  ENDED_ASKING,
  GOT_ANSWER,
  GOT_MESSAGE,
  IS_DONE,
  LEFT_QUEUE,
  PUT_UP,
  RUNS_AGAIN,
  STILL_RUNS,
  STOPPED,
} from "../../shared/facts.js";
import { FOUND_CONFLICT } from "../../shared/forecast.js";
import { firstsOf, goesOnIn, isCommitted, worksOf } from "../../shared/landing.js";
import { atItsLimit, type Limits, pausedBy, spentUpBy } from "../../shared/limits.js";
import { hasPhaseLeft } from "../../shared/plan-left.js";
import { shortName } from "../../shared/session-name.js";
import { awaited } from "../../shared/still-runs.js";
import type { Checked } from "../../shared/test-runs.js";
import { isFromHandoff } from "../plans/handoffs.js";
import type { AfterPhase, PlanView } from "../plans/plans.js";
import type { FolderLeft, SessionInfo, Sessions, WouldConflict } from "../sessions/sessions.js";
import { checkedWords, counted, lastAnswerOf, leftWords, timeOf } from "./coordinator.js";
import type { TookBack, Words } from "./words.js";
import { isMadeFor } from "./worktrees.js";

/** How long the first fact of a wake waits for others to go with it. */
export const WAKE_MS = 60_000;
/** The most facts a wake lists. */
const MOST = 50;
/** Characters of anything a fact quotes. */
const QUOTED = 500;

type WakesDeps = {
  /** Null until main has made them. */
  sessions: () => Pick<Sessions, "list" | "say" | "working" | "claudeSession" | "linkOf" | "wasCut"> | null;
  /** The name the window shows a session under. */
  nameOf: (id: string) => string;
  /** Whether a card or surface in the session waits for the user. */
  cardWaits: (id: string) => boolean;
  /** The messages of a Claude Code session, as stored on disk. */
  conversation: (claudeSession: string) => Promise<UIMessage[]>;
  /** The calls made in the last turn of a Claude Code session, as stored on disk. */
  lastCalls: (claudeSession: string) => Promise<TurnCall[]>;
  /** How the work in a Claude Code session in `cwd` was checked, but for the file of its `plan`; null when no edit shows. */
  checked: (claudeSession: string, cwd: string, plan: string | null) => Promise<Checked | null>;
  /** What a folder holds that isn't committed or pushed. */
  workLeft: (cwd: string) => Promise<FolderLeft>;
  /** What the user took back of what each coordinator decided, and whether it heard so. */
  words: Pick<Words, "tookBack" | "noteBack">;
  /** The plan session `id` runs a phase of, with all its phases; null without one. */
  planOf: (id: string) => PlanView | null;
  /** What comes after the phase that ended in the turn session `id` just ended; null when none did. */
  afterPhase: (id: string) => AfterPhase | null;
  /** What its sessions are held to now. */
  limits: () => Limits;
  /** Something a fact about session `id` tells couldn't be read; the fact says so too. */
  failed: (id: string, err: unknown) => void;
};

/** Of a session whose turn the person let go on when they took back a message it works on. */
const GOES_ON =
  "They let the turn it was in go on to its end, so until then it still works on it, and may commit more.";

/** What the person took back, and with it what. */
function tookBackWords({ text, quote: word, rule, back }: TookBack): string {
  const what =
    rule === undefined
      ? `and with it your word ${quote(word)}`
      : `so their standing rule ${quote(rule)} covers nothing more there`;
  return `The person took back what you told it, ${quote(text)}, ${what}.${back.stopped ? " They stopped the turn it was in." : ""}`;
}

/** `phase 2 of 5, “PDF service”`, for the phase of `plan` its session runs. */
function phaseWords({ phases, current }: PlanView): string {
  const name = phases.find((p) => p.number === current)?.name;
  return `phase ${current} of ${phases.length}${name ? `, ${quote(name)}` : ""}`;
}

const AFTER_PHASE: Record<AfterPhase, string> = {
  next: "The next one starts by itself, in a new session.",
  you: "The next one waits until the person starts it.",
  nothing: "No phase of its plan is left.",
};

/** Something that happened, for the coordinator to hear of. */
type Fact = {
  at: number;
  /** What the window says of it: the session's short name and `ended a turn`. */
  headline: string;
  /** What the coordinator reads, on one line; null while part of it is being read. */
  text: string | null;
  /** The session it is about; absent when it is about all of them. */
  session?: string;
  /** A turn of that session ended, with `done` when Claude said the work is finished. */
  turn?: "ended" | "done";
  /** The decision the user took back. */
  tookBack?: string;
  /** What it reads in place of `text` once the session was told so: until then that says that it still works on it. */
  toldText?: string;
  /** No reason to wake the coordinator: it goes with the next wake. */
  aside?: true;
  /** The card or surface it says was put up. */
  card?: string;
  /** It went with a message of the user's, so it wakes nobody. The next wake lists it again: the window reads it there. */
  told?: true;
  /** All of the coordinator's sessions are done. It is told only while that is so. */
  allDone?: true;
  /** The 5-hour window lets no new session start. It is told only while that is so. */
  paused?: true;
  /** Its session ran as many turns as the coordinator may write to it in. It is told only while that is so. */
  ranOut?: true;
  /** What would conflict, by its key in `#clashes`. It is told only while that is so. */
  clash?: string;
  /** Its plan waits for the user since then. It is told only while that is so. */
  planWaits?: number;
  /** MoonVane opened again, after it was quit at `closedAt`, or ended without a quit. */
  opened?: { closedAt?: number };
  /** How MoonVane opening found the session, told with `opened`: whether that still holds. */
  found?: () => boolean;
};

/** A coordinator stopped: what it reads of it once the user started it `again`, null until then. */
type Stop = { at: number; error?: string; tries?: number; again: number | null };

/** What a coordinator hasn't heard yet. */
type Held = {
  /** How often it stopped itself since it last heard anything. */
  stops: Stop[];
  /** It had spent the day's dollars, `usd` with its sessions. That alone never wakes it: it would cost a turn. */
  spent?: { at: number; usd: number };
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
  /** The cards and surfaces told of that are still open. */
  open: Set<string>;
};

/** Its work is over: it is done, or only what isn't committed keeps it from that and it stays, so that is no matter. */
const isThrough = ({ done, finished, wayOut }: SessionInfo): boolean =>
  done === true || (finished === true && wayOut?.stays !== undefined);

const KINDS: Record<Ask["kind"], string> = {
  approval: "an approval card",
  question: "a question card",
  trust: "a folder trust card",
  compact: "a card",
  proposal: "a proposal",
  surface: A_SCREEN,
};

/** On one line, so that nothing quoted can pass for a fact of its own. */
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);
/** With its own quotation marks made plain, so that it can't end here and go on as MoonVane's words. */
const quote = (text: string) => `“${cut(oneLine(text), QUOTED).replace(/[“”]/g, '"')}”`;

function askOf(msg: HostMsg): Ask | null {
  if (msg.type === "card") return msg.card;
  return msg.type === "surface" ? { ...msg.surface, kind: "surface" } : null;
}

const wakes = (fact: Fact): boolean => !fact.aside && !fact.told;

/** What a session left whose folder is gone. */
const WENT = "what wasn't committed went with its folder";

/** `14 turns in`, for how far a session was. */
const ranFor = (turns = 0): string => `${counted(turns, "turn")} in`;

/** `14 hours`, for how long MoonVane was closed. */
function lasted(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "less than a minute";
  if (minutes < 60) return counted(minutes, "minute");
  const hours = Math.round(minutes / 60);
  return hours < 48 ? counted(hours, "hour") : counted(Math.round(hours / 24), "day");
}

const named = (of: unknown, key: string): string[] =>
  (Array.isArray(of) ? of : []).flatMap((one) => (isObject(one) && typeof one[key] === "string" ? [one[key]] : []));

/** What a coordinator reads of a card of its own that MoonVane closed on, when it has sessions `on` these branches; null for any other call. */
function lostWords({ name, input }: TurnCall, on: (branch: string) => boolean): string | null {
  const given = isObject(input) ? input : {};
  if (name.endsWith("__ask_user")) {
    const options = named(given.options, "label").map(quote).join(", ");
    return `Your question ${quote(String(given.question))} was open when MoonVane closed. The person hasn't answered it, and its card is gone. Its options: ${options}.`;
  }
  if (!name.endsWith("__start_sessions")) return null;
  const [names, branches] = [named(given.sessions, "name"), named(given.sessions, "branch")];
  // By its branch: a name can change, and an earlier session can have the same.
  const isStarted = (at: number) => on(branches[at] ?? "");
  const started = names.filter((_, at) => isStarted(at));
  const rest = names.filter((_, at) => !isStarted(at));
  const all = (some: string[]) => some.map(quote).join(", ");
  if (started.length === 0)
    return `Your proposal of ${all(rest)} was open when MoonVane closed. Nothing of it started, and its card is gone.`;
  return `MoonVane closed as it started what you proposed. These started: ${all(started)}.${rest.length > 0 ? ` These didn't: ${all(rest)}.` : ""}`;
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

function reportWords({ done, left, learned }: Report): string {
  const said = (text: string) => (text.trim() ? quote(text) : "nothing");
  return `done ${said(done)}; left ${said(left)}; learned ${said(learned)}`;
}

type Closed = Extract<HostMsg, { type: "card-closed" | "surface-closed" }>;

/** The user's answer to what closed; null when it left without one. */
function answerIn(msg: Closed): string | null {
  const { outcome } = msg;
  if (!outcome || "cancelled" in outcome) return null;
  if ("answer" in outcome) return answerWords(outcome.answer);
  if (outcome.status !== "sent") return null;
  return quote(outcome.picks.join(", ") || outcome.action || "sent");
}

/**
 * Claude's last words in the turn that ended at `at`, in a stored conversation; null when it said nothing in it. A
 * message the user had queued may stand after that turn already, with nothing under it or as a later turn.
 */
function turnAnswerOf(messages: readonly UIMessage[], at: number): string | null {
  const starts = messages.flatMap((m, i) => (m.role === "user" && !m.metadata?.[STEERED_FLAG] ? [i] : []));
  const turns = [-1, ...starts].map((start, n) => ({
    ran: messages[start]?.metadata?.[TURN_FLAG] as TurnInfo | undefined,
    said: messages.slice(start + 1, starts[n]).filter((m) => m.role === "assistant"),
  }));
  const ended = turns.findLast(({ ran, said }) => (ran ? ran.startedAt <= at : said.length > 0));
  return ended ? lastAnswerOf(ended.said) : null;
}

/**
 * Keeps the `MOST` facts that say most and counts the rest: first the turn ends a later one of the same session
 * replaces, oldest first, then what isn't a turn's end.
 */
function sumUp(held: Held): void {
  while (held.facts.length > MOST) {
    const { facts } = held;
    const replaced = facts.findIndex(
      (f, i) => f.turn === "ended" && facts.some((later, j) => j > i && later.turn && later.session === f.session),
    );
    // A conflict is told once while it stands, so one that is dropped would never be told.
    // That MoonVane was closed and what that did is told once too.
    const once = (f: Fact) => f.clash !== undefined || f.opened !== undefined || f.found !== undefined;
    const other = facts.findIndex((f) => !f.turn && !once(f));
    const any = facts.findIndex((f) => !once(f));
    const [out] = facts.splice([replaced, other, any].find((at) => at >= 0) ?? 0, 1);
    if (out?.turn) held.turnEnds += 1;
    else held.others += 1;
  }
}

/** That the coordinator itself stopped, and that it goes on: without it, it would take a gap for a quiet hour. */
function stopWords({ at, error, again }: Stop, now: number): string {
  const why = error === undefined ? "The person stopped you" : `You stopped: ${quote(error)}`;
  return `${timeOf(at, now)} ${why}. The person started you again at ${timeOf(again ?? now, now)}.`;
}

/** What the window says before the turn of a wake: the coordinator had stopped, and the user started it again. */
function againOf(stop: Stop | undefined): Pick<SaidBy, "again"> {
  if (!stop || stop.again === null) return {};
  const { at: _, again, ...why } = stop;
  return { again: { at: again, ...why } };
}

/** Why nothing woke it for a while. */
const spentWords = ({ at, usd }: NonNullable<Held["spent"]>, now: number) =>
  `${timeOf(at, now)} You and your sessions had spent $${usd}, as much as the person let you in a day. No new session started and nothing woke you until the day ended or the person raised that.`;

const factLine = ({ at, text }: Fact, now: number) => `${timeOf(at, now)} ${text}`;

function wakeText({ stops, spent, facts, turnEnds, others }: Held, now: number): string {
  const earlier = [
    ...(turnEnds > 0 ? [counted(turnEnds, "earlier turn end")] : []),
    ...(others > 0 ? [counted(others, "other earlier fact")] : []),
  ];
  return [
    ...stops.map((stop) => stopWords(stop, now)),
    ...(spent ? [spentWords(spent, now)] : []),
    ...facts.map((f) => factLine(f, now)),
    ...(earlier.length > 0 ? [`and ${earlier.join(" and ")}`] : []),
  ].join("\n");
}

/** What a turn that ended asks: one that asks with its report isn't done until it has the answer. */
const askedAt = (done: boolean, asked: SessionInfo["asked"]) =>
  !done || asked?.answers !== undefined ? asked : undefined;

export class Wakes {
  #deps: WakesDeps;
  /** By the coordinator's id. */
  #held = new Map<string, Held>();
  /** The wake of each coordinator that went to its host and not yet to Claude, by the coordinator's id. */
  #sent = new Map<string, Held>();
  /** The wake Claude has a turn on in each coordinator, by the coordinator's id. */
  #answered = new Map<string, Held>();
  /** The facts that went with the message Claude has a turn on in each coordinator, by the coordinator's id. */
  #given = new Map<string, Fact[]>();
  /** The coordinators in a turn on a wake that the user hasn't written into. */
  #onWake = new Set<string>();
  /** The running sessions of coordinators. */
  #seen = new Map<string, Seen>();
  /** The coordinators with a session that worked, or wasn't done, since they were last told that all are. */
  #unfinished = new Set<string>();
  /** What the last merge forecast found for each coordinator, by what conflicts and in which files. */
  #clashes = new Map<string, ReadonlySet<string>>();
  /** The plans that wait for the user, as Needs you has them. */
  #plansWait: readonly PlanNeed[] = [];
  /** The sessions whose coordinator heard, or knew at the launch, that they ran as many turns as it may write to them in. */
  #ranOut = new Set<string>();
  /**
   * The sessions of coordinators that stopped: when, and how far each was, in the window's words. One that `rested` was
   * between two turns when MoonVane closed, and couldn't start at the launch.
   */
  #stopped = new Map<string, { at: number; left: Promise<string>; cut: boolean; rested?: boolean; gone?: boolean }>();

  constructor(deps: WakesDeps) {
    this.#deps = deps;
  }

  /** Whether session `id` is a coordinator in a turn nobody asked for, so that its end is no news. */
  onWake(id: string): boolean {
    return this.#onWake.has(id);
  }

  /** A message from a session's host, after the sessions and Needs you took it. */
  heard(id: string, msg: HostMsg): void {
    const session = this.#session(id);
    if (session?.coordinator) this.#heardCoordinator(id, msg);
    else if (session?.startedBy !== undefined) this.#heardSession(session, session.startedBy, msg);
    else if (session && msg.type === "work") {
      // It can go on with the work of a coordinator's session, in that one's worktree.
      const by = this.#sessions()
        ?.list()
        .find((s) => s.cwd === session.cwd && s.startedBy !== undefined && s.state !== "queued")?.startedBy;
      if (by !== undefined) this.#unfinished.add(by);
    }
  }

  /**
   * The user took back something coordinator `id` decided. That is kept until it had a turn on it, so it hears of it
   * after a quit too.
   */
  tookBack(id: string): void {
    const own = this.#session(id)?.link;
    const told = [this.#held, this.#sent, this.#answered].flatMap((of) => of.get(id)?.facts ?? []);
    const news = this.#deps.words.tookBack(
      (d, coordinator) => coordinator === own && !d.back.heard && !told.some((f) => f.tookBack === d.id),
    );
    for (const one of news) {
      const { id: decision, session: link, back } = one;
      const session = this.#sessions()
        ?.list()
        .find((s) => s.link === link);
      const name = session && this.#deps.nameOf(session.id);
      const who = session && name !== undefined ? this.#linkTo(session.id, name) : "A session that is closed";
      const known = `${who} no longer goes by your message. ${tookBackWords(one)}`;
      this.#hold(id, {
        at: back.at,
        headline: `you took back what ${name === undefined ? "a session" : shortName(name)} was told`,
        // It may go on for long, and by the message until its end.
        ...(session && this.#goesOnBy(session.id, one)
          ? { text: `${known} ${GOES_ON}`, toldText: known }
          : { text: known }),
        session: session?.id ?? link,
        tookBack: decision,
      });
    }
  }

  /** Whether session `id` works on by a message that was taken back, until its turn ends. */
  #goesOnBy(id: string, { got, back }: TookBack): boolean {
    return got !== null && !back.stopped && back.told === "waits" && this.#sessions()?.working(id) === true;
  }

  /**
   * What the sessions' folders hold was just read, and those that are finished are marked done: tells each coordinator
   * whose sessions all are, once until one of them works again.
   */
  settled(): void {
    const list = this.#sessions()?.list() ?? [];
    for (const s of list)
      if (s.startedBy !== undefined && !isThrough(goesOnIn(s, list))) this.#unfinished.add(s.startedBy);
    for (const id of this.#unfinished) {
      if (!list.some((s) => s.id === id)) this.#unfinished.delete(id);
      else if (this.#allDone(id)) this.#tellAllDone(id);
    }
  }

  /**
   * The merge forecast compared a repository's folders, and the list has what it found. Each coordinator is told of a
   * conflict that is new, or in other files than before, and no more of one that is gone before it was told.
   */
  compared(): void {
    const list = this.#sessions()?.list() ?? [];
    for (const { id } of list.filter((s) => s.coordinator)) {
      const now = this.#clashesOf(id, list);
      const before = this.#clashes.get(id);
      this.#clashes.set(id, new Set(now.keys()));
      this.#dropGone(id);
      // Of the person's sessions in one folder another may have to be named by now.
      for (const fact of this.#held.get(id)?.facts ?? []) Object.assign(fact, now.get(fact.clash ?? ""));
      for (const [clash, { session, text }] of now)
        if (!before?.has(clash)) this.#hold(id, { at: Date.now(), headline: FOUND_CONFLICT, text, session, clash });
    }
  }

  /** Drops what is held of conflicts that are gone, or in other files by now, and of one held twice the older. */
  #dropGone(id: string): void {
    const held = this.#held.get(id);
    if (!held) return;
    const now = this.#clashes.get(id);
    held.facts = held.facts.filter(
      ({ clash }, i) =>
        clash === undefined || (now?.has(clash) && !held.facts.some((f, j) => j > i && f.clash === clash)),
    );
    // You went on with it.
    held.facts = held.facts.filter((f) => !f.planWaits || this.#plansWait.some((n) => n.at === f.planWaits));
    if (!held.facts.some(wakes)) held.due = false;
  }

  /** What the sessions of coordinator `id` would conflict with now, each pair once: the text, by what conflicts where. */
  #clashesOf(id: string, list: readonly SessionInfo[]): Map<string, { session: string; text: string }> {
    const its = firstsOf(list, id);
    return new Map(
      its.flatMap((s) =>
        (s.wouldConflict ?? []).flatMap((clash) => {
          const words = this.#clashWords(s, clash, its, list);
          if (words === null) return [];
          // The person's sessions in one folder conflict as one, and as they come and go it is the same conflict.
          const other = "branch" in clash ? clash.branch : list.find((o) => o.id === clash.session)?.cwd;
          const text = `${words}, in ${quote(clash.files.join(", "))}`;
          return [[JSON.stringify([s.cwd, other, clash.files]), { session: s.id, text }] as const];
        }),
      ),
    );
  }

  /** What session `s` of a coordinator would conflict with, unless another line of `its` says so. */
  #clashWords(
    s: SessionInfo,
    clash: WouldConflict,
    its: readonly SessionInfo[],
    list: readonly SessionInfo[],
  ): string | null {
    const link = (o: SessionInfo) => this.#linkTo(o.id, this.#deps.nameOf(o.id));
    if ("branch" in clash) return `${link(s)} would conflict with ${quote(clash.branch)}, the branch it lands on`;
    const other = list.find((o) => o.id === clash.session);
    if (!other) return null;
    // Both of a pair have it: the first one's line is for both.
    if (its.includes(other))
      return its.indexOf(other) > its.indexOf(s)
        ? `${link(s)} and ${link(other)} would conflict if both were merged now`
        : null;
    // One of the person's that goes on in the worktree of one of these conflicts as that one does.
    if (its.some((o) => o.cwd === other.cwd)) return null;
    return `${link(s)} would conflict with ${link(other)}, a session of the person's own`;
  }

  /**
   * Whether coordinator `id` has sessions, and each is done and at rest with all its work committed. Of one that
   * stays, as you left it out on Landing, nothing has to be committed.
   */
  #allDone(id: string): boolean {
    const its = this.#its(id);
    const rests = (s: SessionInfo) =>
      s.state === "running" && s.stoppedAt === undefined && this.#sessions()?.working(s.id) === false;
    const isOver = (s: SessionInfo) => isThrough(s) && (s.wayOut?.stays !== undefined || isCommitted(s));
    /** Claude can say that all is done when only its phase is. */
    const goesOn = (s: SessionInfo) => {
      const plan = this.#deps.planOf(s.id);
      return plan !== null && hasPhaseLeft(plan);
    };
    return its.length > 0 && its.every((s) => isOver(s) && rests(s) && !goesOn(s) && !this.#deps.cardWaits(s.id));
  }

  /** The sessions its own go on in. */
  #its(id: string): SessionInfo[] {
    return worksOf(this.#sessions()?.list() ?? [], id);
  }

  #tellAllDone(id: string): void {
    this.#unfinished.delete(id);
    // One that is still held was so before a session worked again.
    const held = this.#held.get(id);
    if (held) held.facts = held.facts.filter((f) => !f.allDone);
    this.#hold(id, {
      ...{ at: Date.now(), headline: "all its sessions are done", allDone: true },
      text: this.#allDoneWords(id),
    });
  }

  /** Branches, since the same commit can be on more than one. */
  #allDoneWords(id: string): string {
    const its = this.#its(id);
    const goes = its.filter((s) => !s.wayOut?.stays);
    const branches = goes.filter((s) => s.workLeft?.commits).length;
    const stay = its.filter((s) => s.wayOut?.stays === "left-out").length;
    const builtOn = its.length - goes.length - stay;
    const waits =
      branches === 0
        ? "Nothing waits"
        : `${counted(branches, "branch", "branches")} ${branches === 1 ? "waits" : "wait"}`;
    const here = goes.filter((s) => s.workLeft?.noRemote).length;
    const push =
      here > 0 && here === goes.length
        ? "None of it is pushed, as there is no remote to push to."
        : `${waits} to be pushed, which is the person's to do or to ask for.`;
    const local =
      here > 0 && here < goes.length ? ` The work of ${counted(here, "session")} has no remote to push to.` : "";
    const done = `Every session you started is done, with all of ${goes.length < its.length ? "the work that goes out" : "its work"} committed.`;
    const left =
      stay > 0
        ? ` The person left ${counted(stay, "session")} out, so nothing of ${stay === 1 ? "it" : "them"} waits.`
        : "";
    const on =
      builtOn > 0 ? ` ${counted(builtOn, "session")} built on that ${builtOn === 1 ? "stays" : "stay"} too.` : "";
    return `${done} ${push}${local}${left}${on}`;
  }

  /** Session `id` started on a later phase of its plan. That is as planned, so it goes with what comes next. */
  phaseStarted(id: string): void {
    const session = this.#session(id);
    const plan = this.#deps.planOf(id);
    if (session?.startedBy === undefined || !plan) return;
    const text = `is the session its plan goes on in: it runs ${phaseWords(plan)}.`;
    this.#note(session, session.startedBy, `runs phase ${plan.current}`, text, { aside: true });
  }

  /**
   * The plans that wait for the user are `needs` now. The coordinator hears of one that is new, unless it reads that
   * already: the end of the phase says that the next one waits for the user, and a session that stopped is told as that.
   * One that waits since before MoonVane opened (`isBack`) wakes nobody.
   */
  plansWait(needs: readonly PlanNeed[], isBack = false): void {
    const before = this.#plansWait;
    this.#plansWait = needs;
    for (const { sessionId, state, phase, phases, message, at } of needs) {
      const session = this.#session(sessionId);
      if (session?.startedBy === undefined || session.state === "stopped" || session.stoppedAt !== undefined) continue;
      if (state === "handoff" || before.some((n) => n.sessionId === sessionId && n.at === at)) continue;
      const text = `has a plan that waits for the person, at phase ${phase} of ${phases}: ${quote(message)}`;
      this.#note(session, session.startedBy, "waits with its plan", text, {
        planWaits: at,
        ...(isBack ? { aside: true } : {}),
      });
    }
  }

  /** A session that waited in the queue started at its turn, or couldn't and why. */
  leftQueue(id: string, error?: string): void {
    const session = this.#session(id);
    if (session?.startedBy === undefined) return;
    if (error === undefined) this.#note(session, session.startedBy, "started", `${LEFT_QUEUE}.`);
    else
      this.#note(
        session,
        session.startedBy,
        "couldn't start",
        `couldn't start at its turn in the queue: ${quote(error)}. Only the person can try again.`,
      );
  }

  /** What coordinators are held to changed: they are told of a limit that is reached, and woken where one no longer is. */
  limitsChanged(now: Limits, before: Limits): void {
    const paused = pausedBy(now);
    if (paused && !pausedBy(before)) this.#windowReached(paused);
    const list = this.#sessions()?.list() ?? [];
    for (const s of list) if (s.startedBy !== undefined) this.#countTurns(s, s.startedBy);
    for (const { id } of list.filter((s) => s.coordinator)) {
      const usd = spentUpBy(list, id, now);
      if (usd !== null && spentUpBy(list, id, before) === null) this.#heldFor(id).spent = { at: Date.now(), usd };
      this.#wake(id);
    }
  }

  /** Tells coordinator `by`, once, that `session` ran as many turns as it may write to it in. */
  #countTurns(session: SessionInfo, by: string): void {
    const { id, turns = 0, done } = session;
    const limits = this.#deps.limits();
    if (!atItsLimit(session, limits)) this.#ranOut.delete(id);
    // Of one that hasn't run since the launch it may have heard so before that.
    else if (!done && this.#seen.has(id) && !this.#ranOut.has(id)) {
      this.#ranOut.add(id);
      const text = `has run ${counted(turns, "turn")}: the person lets you write to a session only until it has run ${limits.turns}, so nothing more of yours goes to it. They still can.`;
      this.#note(session, by, `reached ${turns} turns`, text, { ranOut: true });
    }
  }

  /** The plan's 5-hour window lets no new session start: each coordinator whose work isn't done hears so. */
  #windowReached({ used, resetsAt }: { used: number; resetsAt: number }): void {
    const now = Date.now();
    for (const { id, coordinator } of this.#sessions()?.list() ?? [])
      if (coordinator && this.#its(id).some((s) => !s.done))
        this.#hold(id, {
          ...{ at: now, paused: true },
          headline: `the 5-hour window reached ${used}%`,
          text: `The 5-hour window is at ${used}%: no new session starts until ${timeOf(resetsAt, now)}. The running ones go on, and only the person can lift that.`,
        });
  }

  /**
   * MoonVane opened with the sessions it had when it quit at `quitAt`, or null when it ended without a quit, and each of
   * them runs or couldn't. Tells each coordinator whose work isn't done, with the sessions that cut off or left stopped.
   */
  async opened(quitAt: number | null): Promise<void> {
    const at = Date.now();
    const closed = quitAt === null ? {} : { closedAt: quitAt };
    const text =
      quitAt === null
        ? "MoonVane opened. It had ended without a quit, as after a crash or a restart of the machine, so it isn't known since when it was closed."
        : `MoonVane opened. The person had quit it at ${timeOf(quitAt, at)}, so it was closed for ${lasted(at - quitAt)}.`;
    /** For a coordinator with sessions that a restart into a new build, or a crash, left at work. */
    const wentOn = `${quitAt === null ? "MoonVane was started again. It had ended without a quit, as after a crash." : `MoonVane was started again, in a new version. The person had quit it at ${timeOf(quitAt, at)}.`} The sessions that ran went on meanwhile.`;
    const list = this.#sessions()?.list() ?? [];
    await Promise.all(
      list.map(async ({ id, coordinator }) => {
        const lost = coordinator ? await this.#lostCards(id, at) : [];
        if (!coordinator || (lost.length === 0 && this.#its(id).every((one) => one.done))) return;
        const its = list.filter((s) => s.startedBy === id && !s.done && s.state !== "queued");
        const found = await Promise.all(its.map((s) => this.#foundFact(s, at, quitAt ?? at)));
        const held = this.#heldFor(id);
        const headline = quitAt === null ? "MoonVane opened. It had ended without a quit" : "MoonVane opened";
        // It is why the rest is told now, and this doesn't wait for more to come.
        held.facts.unshift(
          { at, headline, text: this.#its(id).some((one) => one.oldBuild) ? wentOn : text, opened: closed },
          ...[...lost, ...found].flatMap((fact) => fact ?? []),
        );
        held.due = true;
        this.#wake(id);
      }),
    );
  }

  /** The questions and proposals of coordinator `id`'s own that were open as MoonVane closed, and whose cards went with that. */
  async #lostCards(id: string, at: number): Promise<Fact[]> {
    // Once it has a turn again, what you wrote there or it did since comes first.
    const found = () => this.#sessions()?.wasCut(id) === true;
    const claude = this.#sessions()?.claudeSession(id) ?? null;
    if (claude === null || !found()) return [];
    const calls = (await this.#read(id, this.#deps.lastCalls(claude))) ?? [];
    const its = this.#its(id);
    return calls.flatMap((call) => {
      const text = call.open ? lostWords(call, (branch) => its.some((s) => isMadeFor(s.cwd, branch))) : null;
      return text === null ? [] : [{ at, headline: "its card is gone", text, found }];
    });
  }

  /**
   * That a session couldn't start again, or that MoonVane closed, at `closedAt` as far as it knows, in the middle of its
   * turn; null when neither is so.
   */
  async #foundFact(session: SessionInfo, at: number, closedAt: number): Promise<Fact | null> {
    const { id, state, error } = session;
    const gone = session.folderGone !== undefined;
    const sessions = this.#sessions();
    const claude = sessions?.claudeSession(id) ?? null;
    const wasCut = () => sessions?.wasCut(id) === true;
    /** One that has stopped since is told as that. */
    const waits = () => {
      const now = this.#session(id);
      return now?.state === "running" && now.stoppedAt === undefined && wasCut();
    };
    const link = this.#linkTo(id, this.#deps.nameOf(id));
    const name = shortName(this.#deps.nameOf(id));
    if (state === "stopped" && error !== undefined) {
      const before = wasCut() ? " It was cut off in the middle of a turn when MoonVane closed." : "";
      const text = `${link} couldn't start again: ${quote(error)}. Only the person can start it again.${before}`;
      const found = () => this.#session(id)?.state === "stopped";
      // Started again by you, it goes on as one that stopped while MoonVane ran does, unless it was between two turns.
      this.#stopped.set(id, { at: closedAt, left: this.#leftIn(session), cut: wasCut(), rested: !wasCut(), gone });
      return { at, headline: `${name} couldn't start again`, text, session: id, found };
    }
    if (session.folderBack && !waits()) {
      const text = `${link} runs again. Its folder was removed while MoonVane was closed, and MoonVane made it again from its branch. Everything committed is there.`;
      const found = () => this.#session(id)?.folderBack === true;
      return { at, headline: `${name} runs again`, text, session: id, found };
    }
    // Without a conversation it starts with its brief, by itself.
    if (claude === null || !waits()) return null;
    const tool = (await this.#read(id, this.#deps.lastCalls(claude)))?.at(-1)?.name;
    const text = [
      `${link} was cut off in the middle of a turn when MoonVane closed, and has done nothing since.`,
      ...(tool ? [`The last tool it called there is ${tool}.`] : []),
    ].join(" ");
    return { at, headline: `${name} was cut off`, text, session: id, found: waits };
  }

  /**
   * What coordinator `id` hasn't heard yet, for the message that goes to Claude now: one fact a line, the oldest that fit
   * in `room` characters, or null for none. They count as heard once that turn ended. What is still being read waits for
   * the wake, and so does all of it when MoonVane just opened, as a wake is about to say that.
   */
  catchUp(id: string, room: number): string | null {
    this.#dropGone(id);
    const held = this.#held.get(id);
    if (!held) return null;
    this.#dropOver(id, held);
    const isSpent = spentUpBy(this.#sessions()?.list() ?? [], id, this.#deps.limits()) !== null;
    if (held.facts.some((f) => f.opened) && !isSpent) return null;
    const now = Date.now();
    const given: Fact[] = [];
    const lines: string[] = [];
    let left = room;
    for (const fact of held.facts.filter((f) => f.text !== null && !f.told)) {
      const line = factLine(fact, now);
      left -= line.length + 1;
      if (left < 0) break;
      given.push(fact);
      lines.push(line);
    }
    this.#given.set(id, given);
    return lines.join("\n") || null;
  }

  /** The user pushed the branch of session `id` from Landing. Its coordinator hears so with what comes next. */
  pushed(id: string, by: string): void {
    const session = this.#session(id);
    if (!session) return;
    const branch = session.branch ? `its branch ${quote(session.branch.name)}` : "its branch";
    this.#note(session, by, "was pushed", `is pushed: the person pushed ${branch} from Landing`, { aside: true });
  }

  /** The user opened `pull` from the branch of session `id` on Landing. Its coordinator hears so with what comes next. */
  openedPull(id: string, by: string, pull: string, draft: boolean): void {
    const session = this.#session(id);
    if (!session) return;
    const text = `has ${draft ? "a draft pull request" : "a pull request"}, ${pull}: the person opened it from Landing`;
    this.#note(session, by, "got its pull request", text, { aside: true });
  }

  /** A session's process ended, and with `moves` starts again right away in this build: that is no news. */
  exited(id: string, moves = false): void {
    this.#onWake.delete(id);
    const session = this.#session(id);
    if (moves) this.#takeBack(id);
    else if (session?.coordinator) this.#coordinatorStopped(id, session.error);
    else if (session?.startedBy !== undefined) void this.#sessionStopped(session, session.startedBy);
  }

  /** Nothing wakes coordinator `id` until the user starts it again. What it was told and didn't answer is held again. */
  #coordinatorStopped(id: string, error: string | undefined, tries?: number): void {
    const held = this.#heldFor(id);
    const last = held.stops.at(-1);
    // Its process ends after its turn did, to start it again.
    if (last?.again !== null) {
      held.stops.push({
        at: Date.now(),
        ...(error === undefined ? {} : { error }),
        ...(tries ? { tries } : {}),
        again: null,
      });
    }
    this.#takeBack(id);
  }

  /** The user started coordinator `id` again, wrote to it, or rewound it to before the turn that failed. */
  #coordinatorGoesOn(id: string): void {
    const last = this.#held.get(id)?.stops.at(-1);
    if (last) last.again ??= Date.now();
  }

  /** A session's process ended, or Claude Code in it: only the user starts it again, so its coordinator has to say so. */
  async #sessionStopped(session: SessionInfo, by: string): Promise<void> {
    const { id, cwd, turns, branch, error } = session;
    const gone = session.folderGone !== undefined;
    // One that never ran has nothing to tell: whoever started it heard why. One whose Claude Code had ended told that.
    const seen = this.#seen.get(id);
    if (!seen) return;
    this.#seen.delete(id);
    const name = this.#deps.nameOf(id);
    const at = Date.now();
    const link = this.#linkTo(id, name);
    const fact: Fact = { at, headline: `${shortName(name)}'s process ended`, text: null, session: id };
    this.#hold(by, fact);
    this.#stopped.set(id, { at, left: this.#leftIn(session), cut: seen.worked, gone });
    const work = await this.#read(id, this.#deps.workLeft(cwd));
    fact.text = [
      `${link} ${STOPPED}.`,
      error === undefined ? "The person stopped it." : quote(error),
      `It was ${ranFor(turns)};${branch ? ` its work is in ${branch.name};` : ""} ${gone ? WENT : work ? leftWords(work) : "what it left couldn't be read"}.`,
    ].join(" ");
    this.#wake(by);
  }

  /** How far a session was when it stopped, for the line the window says under that it was started again. */
  async #leftIn({ id, cwd, turns, folderGone }: SessionInfo): Promise<string> {
    if (folderGone) return `${ranFor(turns)} · its folder was gone`;
    const work = await this.#read(id, this.#deps.workLeft(cwd));
    return work?.files ? `${ranFor(turns)} · ${counted(work.files, "file")} not committed` : ranFor(turns);
  }

  /** The user started a session of a coordinator's again. It is told, unless it hasn't begun: then it gets its brief. */
  async #startedAgain(id: string): Promise<void> {
    const stop = this.#stopped.get(id);
    if (!stop) return;
    this.#stopped.delete(id);
    const again = Date.now();
    const session = this.#session(id);
    if (session?.startedBy !== undefined) {
      const name = this.#deps.nameOf(id);
      this.#hold(session.startedBy, {
        ...{ at: again, headline: `${shortName(name)} runs again`, session: id, aside: true },
        text: `${this.#linkTo(id, name)} ${RUNS_AGAIN}.`,
      });
    }
    if (stop.rested || this.#sessions()?.claudeSession(id) == null) return;
    // It is told right now to do nothing more on a message you took back, and this would have it go on.
    if (this.#deps.words.tookBack((d) => d.session === session?.link && d.back.told === "waits").length > 0) return;
    const text = `You were stopped at ${timeOf(stop.at, again)} and started again at ${timeOf(again, again)}.${stop.gone ? "" : " Check what was left uncommitted before you go on."}`;
    const left = await stop.left;
    const how = { at: again, left, ...(stop.cut ? { cut: true as const } : {}) };
    this.#sessions()?.say(id, text, { who: "moonvane", label: "restart", again: how });
  }

  #heardCoordinator(id: string, msg: HostMsg): void {
    if (msg.type === "failed") this.#coordinatorStopped(id, msg.error, msg.gone ? undefined : msg.tries);
    if (msg.type === "failed" || msg.type === "ready") this.#given.delete(id);
    if (msg.type === "rewound") this.#untell(id);
    if (["ready", "work", "session"].includes(msg.type)) this.#coordinatorGoesOn(id);
    if (msg.type === "said") {
      const sent = this.#sent.get(id);
      if (sent) this.#answered.set(id, sent);
      this.#sent.delete(id);
      this.#onWake.add(id);
    } else if (msg.type === "idle" || msg.type === "sent") this.#onWake.delete(id);
    if (msg.type === "idle") this.#hadWake(id);
    if (msg.type === "ready") this.#coordinatorReady(id);
    // What may have been in the way of a wake is gone.
    if (["ready", "session", "idle", "card-closed"].includes(msg.type)) this.#wake(id);
  }

  #coordinatorReady(id: string): void {
    this.tookBack(id);
    // Nothing woke it since, so what it was to be told of that before a quit it never heard.
    const usd = spentUpBy(this.#sessions()?.list() ?? [], id, this.#deps.limits());
    if (usd !== null) this.#heldFor(id).spent ??= { at: Date.now(), usd };
  }

  /** Coordinator `id` had its turn on the last wake, so what the user took back needn't be told again. */
  #hadWake(id: string): void {
    for (const { tookBack } of this.#answered.get(id)?.facts ?? [])
      if (tookBack !== undefined) this.#deps.words.noteBack(tookBack, { heard: true });
    this.#answered.delete(id);
    for (const fact of this.#given.get(id) ?? []) fact.told = true;
    this.#given.delete(id);
    this.#calm(id);
  }

  /** The message that facts went with can be gone from the conversation of coordinator `id`: they are news again. */
  #untell(id: string): void {
    const held = this.#held.get(id);
    if (!held?.facts.some((f) => f.told)) return;
    for (const fact of held.facts) delete fact.told;
    if (held.facts.some(wakes)) this.#wakeInAMinute(id, held);
  }

  #heardSession(session: SessionInfo, by: string, msg: HostMsg): void {
    if (msg.type === "ready") {
      this.#seen.set(session.id, { worked: false, done: false, open: new Set() });
      void this.#startedAgain(session.id);
    }
    if (msg.type === "failed" && msg.gone) void this.#sessionStopped(session, by);
    // What was so at the last launch is no news.
    if (msg.type === "ready" && atItsLimit(session, this.#deps.limits())) this.#ranOut.add(session.id);
    if (msg.type === "turn") this.#countTurns(session, by);
    const seen = this.#seen.get(session.id);
    if (!seen) return;
    if (msg.type === "work") {
      this.#unfinished.add(by);
      seen.worked = true;
      seen.done = false;
    } else if (msg.type === "work-done") seen.done = true;
    else if (msg.type === "idle" && seen.worked) {
      seen.worked = false;
      void this.#turnEnded(session, by, seen.done);
    } else if (msg.type === "sent") this.#heardSent(session, by, msg.text);
    else if (msg.type === "report") this.#note(session, by, "reported", `reported: ${reportWords(msg)}`);
    else this.#heardAsk(session, by, seen, msg);
  }

  #heardSent(session: SessionInfo, by: string, text: string): void {
    // The person wrote none of it, and that the work goes on in this session is told as that.
    if (session.handoff && isFromHandoff(text)) return;
    this.#note(session, by, "took up your reply", `${GOT_MESSAGE}: ${quote(text)}`);
  }

  #heardAsk(session: SessionInfo, by: string, seen: Seen, msg: HostMsg): void {
    const ask = askOf(msg);
    // A surface comes again each time Claude changes it.
    if (ask && !seen.open.has(ask.id)) {
      seen.open.add(ask.id);
      const put = `${PUT_UP} ${KINDS[ask.kind]}`;
      this.#note(session, by, put, `${put} for the person: ${askWords(ask)}`, { card: ask.id });
    }
    if (msg.type !== "card-closed" && msg.type !== "surface-closed") return;
    seen.open.delete(msg.id);
    const answer = answerIn(msg);
    if (answer === null) return;
    // Answered before it was told of it, or an approval, on which its session goes on: nothing it has to tell you.
    const put = this.#held.get(by)?.facts.find((f) => f.card === msg.id && wakes(f));
    if (put) put.aside = true;
    const isApproval = msg.outcome && "answer" in msg.outcome && "decision" in msg.outcome.answer;
    this.#note(session, by, "got your answer", `${GOT_ANSWER}: ${answer}`, put || isApproval ? { aside: true } : {});
    this.#calm(by);
  }

  /** A fact about `session` for coordinator `by`: `what` as the window says it, `text` as the coordinator reads it. */
  #note(
    session: SessionInfo,
    by: string,
    what: string,
    text: string,
    more: Pick<Fact, "ranOut" | "aside" | "card" | "planWaits"> = {},
  ): void {
    const name = this.#deps.nameOf(session.id);
    this.#hold(by, {
      at: Date.now(),
      headline: `${shortName(name)} ${what}`,
      text: `${this.#linkTo(session.id, name)} ${text}`,
      session: session.id,
      ...more,
    });
  }

  /** Its turn ended, with `done` when Claude said the work is finished: what it says and left is read right away. */
  async #turnEnded({ id, cwd }: SessionInfo, by: string, done: boolean): Promise<void> {
    const name = this.#deps.nameOf(id);
    const what = done ? IS_DONE : ENDED;
    // Before the read: the session may be archived meanwhile.
    const link = this.#linkTo(id, name);
    const at = Date.now();
    const turn = done ? "done" : "ended";
    const plan = this.#deps.planOf(id);
    const after = plan && this.#deps.afterPhase(id);
    const phase = plan && after ? [`That ended ${phaseWords(plan)}. ${AFTER_PHASE[after]}`] : [];
    const fact: Fact = {
      ...{ at, headline: `${shortName(name)} ${what}`, text: null, session: id, turn },
      // The plan goes on as the person had it, so there is nothing to decide.
      ...(after === "next" ? { aside: true } : {}),
    };
    this.#hold(by, fact);
    const claude = this.#sessions()?.claudeSession(id) ?? null;
    const read = (of: string, words: Promise<string>) =>
      words.catch((err: unknown) => {
        this.#deps.failed(id, err);
        return `${of} couldn't be read.`;
      });
    const [work, answer] = await Promise.all([
      done ? read("How its work stands", this.#workWords(claude, cwd, plan?.path ?? null)) : null,
      read("Its last answer", this.#answerWords(claude, at)),
    ]);
    const { asked, background } = this.#session(id) ?? {};
    const runs = awaited(background);
    // Its host says what it asks beside the turn's end, so only now is that known.
    const asks = askedAt(done, asked);
    if (asks) this.#askedToo(by, fact, name);
    fact.text = [
      asks ? `${link} ${ENDED_ASKING}: ${quote(asks.question)}.` : `${link} ${what}.`,
      ...phase,
      ...(runs.length === 0 ? [] : [`${STILL_RUNS}: ${runs.map((t) => quote(t.description)).join(", ")}.`]),
      ...(work === null ? [] : [work]),
      answer,
    ].join(" ");
    this.#wake(by);
  }

  /** The turn `fact` tells of ended with a question, so it wakes coordinator `by` also when the next phase started. */
  #askedToo(by: string, fact: Fact, name: string): void {
    Object.assign(fact, { headline: `${shortName(name)} ${ENDED} with a question`, turn: "ended" });
    const held = this.#heldFor(by);
    if (fact.aside && !held.facts.some(wakes)) this.#wakeInAMinute(by, held);
    delete fact.aside;
  }

  async #workWords(claude: string | null, cwd: string, plan: string | null): Promise<string> {
    const checked = claude === null ? null : await this.#deps.checked(claude, cwd, plan);
    const left = leftWords(await this.#deps.workLeft(cwd));
    return `MoonVane checked: ${checked === null ? "no edits seen, though a command can have made some" : checkedWords(checked)}; ${left}.`;
  }

  async #answerWords(claude: string | null, at: number): Promise<string> {
    const answer = claude === null ? null : turnAnswerOf(await this.#deps.conversation(claude), at);
    return answer === null ? "It said nothing in it." : `Its last answer: ${quote(answer)}`;
  }

  /** What a fact tells was read; null when it couldn't be, which is reported. */
  #read<T>(id: string, reading: Promise<T>): Promise<T | null> {
    return reading.catch((err: unknown) => {
      this.#deps.failed(id, err);
      return null;
    });
  }

  #heldFor(coordinator: string): Held {
    const held = this.#held.get(coordinator);
    if (held) return held;
    const first: Held = { stops: [], facts: [], turnEnds: 0, others: 0, due: false };
    this.#held.set(coordinator, first);
    return first;
  }

  #hold(coordinator: string, fact: Fact): void {
    const held = this.#heldFor(coordinator);
    if (!fact.aside && !held.facts.some(wakes)) this.#wakeInAMinute(coordinator, held);
    held.facts.push(fact);
    sumUp(held);
  }

  #wakeInAMinute(coordinator: string, held: Held): void {
    setTimeout(() => {
      held.due = true;
      this.#wake(coordinator);
    }, WAKE_MS);
  }

  /** With nothing left that wakes coordinator `id`, the minute starts anew at the next fact that does. */
  #calm(id: string): void {
    const held = this.#held.get(id);
    // The timer of the first fact has the old one.
    if (held && !held.facts.some(wakes)) this.#held.set(id, { ...held, due: false });
  }

  /** A wake Claude never got, or didn't answer, in the coordinator `id` that stopped: it is held again, for the next one. */
  #takeBack(id: string): void {
    const back = this.#sent.get(id) ?? this.#answered.get(id);
    this.#sent.delete(id);
    this.#answered.delete(id);
    if (!back) return;
    const since = this.#heldFor(id);
    since.stops.unshift(...back.stops);
    if (back.spent) since.spent ??= back.spent;
    since.facts.unshift(...back.facts);
    since.turnEnds += back.turnEnds;
    since.others += back.others;
    since.due = true;
    sumUp(since);
  }

  /** Leaves out of what is held for a coordinator what is no longer so. */
  #dropOver(id: string, held: Held): void {
    const waits = this.#deps.words.tookBack((d) => d.back.told === "waits");
    for (const f of held.facts)
      if (f.toldText !== undefined && !waits.some((d) => d.id === f.tookBack)) f.text = f.toldText;
    const allDone = held.facts.find((f) => f.allDone);
    if (allDone && this.#allDone(id)) allDone.text = this.#allDoneWords(id);
    // One works, stopped or changed a file since: that all are done is told once it is so again.
    else if (allDone) {
      held.facts = held.facts.filter((f) => f !== allDone);
      this.#unfinished.add(id);
    }
    // The window reset, or the user raised the share.
    if (!pausedBy(this.#deps.limits())) held.facts = held.facts.filter((f) => !f.paused);
    // You sent it on or started it again yourself, or closed it.
    held.facts = held.facts.filter((f) => f.found?.() ?? true);
    // The user lets it write to that session for longer.
    held.facts = held.facts.filter((f) => !f.ranOut || this.#ranOut.has(f.session ?? ""));
    if (!held.facts.some(wakes)) held.due = false;
  }

  /** Says what is held for a coordinator, once it is due and read, and the coordinator could take it at once. */
  #wake(id: string): void {
    this.#dropGone(id);
    const held = this.#held.get(id);
    if (held) this.#dropOver(id, held);
    const first = held?.facts.find(wakes);
    if (!held?.due || !first || held.facts.some((f) => f.text === null)) return;
    const sessions = this.#sessions();
    const session = this.#session(id);
    if (session?.state !== "running" || session.stoppedAt !== undefined || sessions?.working(id) !== false) return;
    if (this.#sent.has(id) || this.#deps.cardWaits(id)) return;
    // Until the day ends or the user raises that. What they write to it isn't held back.
    if (spentUpBy(sessions.list(), id, this.#deps.limits()) !== null) return;
    const opened = held.facts.find((f) => f.opened);
    // How it found a session is part of what that says.
    const told = held.facts.filter((f) => !opened || !f.found).length;
    const more = told - 1 + held.turnEnds + held.others;
    // A conflict shows at a turn's end, so it would always stand behind that, and it is what may need the user.
    const lead = opened ?? held.facts.find((f) => f.clash !== undefined && !f.told) ?? first;
    const sent = Date.now();
    const wake = { at: lead.at, headline: lead.headline, more, sent, ...lead.opened };
    const by: SaidBy = { who: "moonvane", label: "wake", wake, ...againOf(held.stops.at(-1)) };
    if (!sessions.say(id, wakeText(held, sent), by)) return;
    this.#held.delete(id);
    this.#sent.set(id, held);
  }

  /** The link the coordinator names a session with, in what it reads and what it writes. */
  #linkTo(id: string, name: string): string {
    return `[${oneLine(name).replace(/[[\]\\]/g, "\\$&")}](session:${this.#sessions()?.linkOf(id)})`;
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
