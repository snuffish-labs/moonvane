// The coordinators (decision 0071): a session that plans and watches the other sessions of a repository, or of several
// (decision 0093), and no two of them of one. Starts them, answers what their tools ask from what main already holds,
// starts the sessions they propose once the user presses Start, and sends those a message only under a word or a
// standing rule of the user's. No Electron import, so tests drive it directly.

import { randomUUID } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { git } from "@moonvane/core/diff";
import { planMarkdown } from "@moonvane/core/plan";
import {
  type CoordinateCall,
  capabilitiesFor,
  draftPhasesOf,
  type HostMsg,
  type ImageInput,
  MESSAGE_CHARS,
  type ProposalCard,
  type ProposedSession,
  type ProviderId,
  REPORT_TOOL,
  type Report,
  RULE_CHARS,
  reportOf,
  SAID_FLAG,
  type SaidBy,
} from "@moonvane/core/protocol";
import { numberOfKey } from "@moonvane/pulls/protocol";
import type { UIMessage } from "@tanstack/ai";
import { waitsForReply } from "../../shared/cards.js";
import { ownPart } from "../../shared/copied.js";
import type { AtWork } from "../../shared/decided.js";
import { foldersOf } from "../../shared/folders.js";
import { goesOnIn, type WayOut, worksOf } from "../../shared/landing.js";
import {
  atItsLimit,
  type Limits,
  openOf,
  pausedBy,
  queueOf,
  shareNow,
  spentUpBy,
  type Wait,
  waitsFor,
} from "../../shared/limits.js";
import type { FolderNotes } from "../../shared/notes.js";
import type { Rules } from "../../shared/rules.js";
import type { PhaseEnd } from "../../shared/settings.js";
import { awaited } from "../../shared/still-runs.js";
import type { Checked } from "../../shared/test-runs.js";
import type { PlanView } from "../plans/plans.js";
import { onDisk, repositoryIn, repositoryOf } from "../sessions/repository.js";
import { inGit } from "../sessions/session-folder.js";
import type { FolderLeft, PlanToRun, SessionInfo, SessionItem, Sessions, StartsWith } from "../sessions/sessions.js";
import { indexFor, type Notes } from "./notes.js";
import { type Pictures, readPicture } from "./pictures.js";
import { doneSince, noLongerStands } from "./take-back.js";
import type { TookBack, Words } from "./words.js";
import { inTheWay, isTreeOf, treesOf, type Worktrees } from "./worktrees.js";

/** Characters of a session's last answer, and of each text of its last report, `read_session` returns. */
const LAST_ANSWER = 4000;

/** Characters of what a coordinator is told beside a message: Claude Code cuts more than 10,000, the host's words too. */
const CATCH_UP_CHARS = 9000;
/** How long the sessions may take to read for that: the host waits no longer than its `COORDINATE_MS`. */
const CATCH_UP_MS = 5000;

type CoordinatorsDeps = {
  /** Null until main has made them. */
  sessions: () => Pick<
    Sessions,
    | "list"
    | "repeating"
    | "start"
    | "startFor"
    | "queue"
    | "setStartsWith"
    | "startQueued"
    | "noteCantStart"
    | "addFolder"
    | "ensureRunning"
    | "send"
    | "say"
    | "working"
    | "claudeSession"
    | "linkOf"
    | "passOn"
    | "openAgain"
    | "openedFrom"
    | "hadWorkAt"
    | "waitsForWord"
    | "waitingPictures"
  > | null;
  /** The limits as Settings has them now. */
  limits: () => Limits;
  /** The name the window shows a session under. */
  nameOf: (id: string) => string;
  /** Where a session is in the plan it runs a phase of; null when it runs none. */
  planOf: (id: string) => PlanView | null;
  /** Settings' At the end of a phase. */
  phaseEnd: () => PhaseEnd;
  /** Whether a card or screen in the session waits for the user. */
  cardWaits: (id: string) => boolean;
  /** The messages of a Claude Code session, as stored on disk. */
  conversation: (claudeSession: string) => Promise<UIMessage[]>;
  /** Makes the worktrees of the sessions it starts. */
  worktrees: Pick<Worktrees, "make" | "check">;
  /** What the user typed to each, the words from it, their standing rules and what was sent under either. */
  words: Words;
  /** The pictures the user sent each, which a session it starts can get. */
  pictures: Pictures;
  /** A picture as a proposal shows it: small, as the card goes to every window. */
  thumbnail: (image: ImageInput) => ImageInput;
  /** What the sessions of each repository learned, as its coordinator noted it. */
  notes: Notes;
  /** What a coordinator hasn't heard yet, in at most `room` characters: it counts as heard with that turn. Null for none. */
  catchUp: (coordinator: string, room: number) => string | null;
  /** The user took back something a coordinator decided, which it hasn't heard yet. */
  tookBack: (coordinator: string) => void;
  /** Queued session `id` started at its turn, or couldn't and why. */
  leftQueue: (id: string, error?: string) => void;
  /** What session `id` did since it got a message couldn't be read; the window says so too. */
  failed: (id: string, err: unknown) => void;
};

/**
 * A session that was started, in the worktree `folder`; or why it didn't run, though its row and worktree are there. One
 * that waits has no folder yet, and `queued` says what for.
 */
type StartedSession = { name: string; branch: string } & (
  | { id: string; folder: string }
  | { error: string; folder: string }
  | { id: string; queued: string }
);

type Call<T extends CoordinateCall["tool"]> = Extract<CoordinateCall, { tool: T }>;

/** What answers one call of a coordinator's tools. */
type Reply = (answer: { value: Record<string, unknown> } | { error: string }) => void;

/** A coordinator's `start_sessions` call `ask`, which waits for the user, and its card as they see it. */
type Proposal = { ask: number; card: ProposalCard; reply: Reply };

const NOTHING_STARTED = "The person stopped you, so nothing started.";

/** One session as a coordinator's tools return it. */
type SessionNow = {
  /** `Sessions.linkOf`, not the id main has it under. */
  id: string;
  name: string;
  folder: string;
  /** Whether the coordinator that asks started it. */
  startedByYou: boolean;
  /** Null outside git, and on a detached HEAD. */
  branch: string | null;
  /** Why the branch couldn't be read; absent when it could. */
  branchError?: string;
  state: "queued" | "starting" | "working" | "idle" | "stopped";
  /** What it started that still runs, in its Claude's words; all but a server leave it `working`. Absent for nothing. */
  stillRuns?: string[];
  /** Why a queued one couldn't start at its turn: it waits for the user to try again, no longer for a place. */
  cantStart?: string;
  /** Its folder is gone, with what follows from that; absent while it is there. */
  folderGone?: string;
  /** The phase of a plan it runs: `3 of 5, Export button`. Absent for a session that runs none. */
  phase?: string;
  /** The id of the session that went on with its work, such as the next phase of its plan. Absent while it is the last. */
  goesOnIn?: string;
  /** What it is about; null before its first turn, and for one a coordinator started, whose name says it. */
  task: string | null;
  /** What of it waits for the user. A card says only that it waits: what an approval would run is the user's to read. */
  waits: ("card" | "chat question")[];
  done: boolean;
  /** How a done session's work was checked; null when it isn't done, or edited nothing. */
  checked: string | null;
  /** What its folder holds that isn't committed or pushed; null when that couldn't be read. */
  left: string | null;
  /** The open pull request from its branch, absent when MoonVane knows of none. */
  pull?: string;
  /** The user left it, or what it is built on, out on Landing, so what it holds stays here. */
  leftOut?: true;
};

/** `08:58`, with the day when that isn't `now`'s. */
export function timeOf(at: number, now: number): string {
  // Swedish writes both as they are wanted here: 2026-12-23 and 08:58.
  const day = (ms: number) => new Date(ms).toLocaleDateString("sv-SE");
  const time = new Date(at).toLocaleTimeString("sv-SE", { timeStyle: "short" });
  return day(at) === day(now) ? time : `${day(at)} ${time}`;
}

/**
 * Where `folder`'s coordinator runs: the repository's own folder, since a worktree goes once its branch has landed.
 * `folder` itself outside git, and where that folder has no files to read: a bare repository, or the clone MoonVane
 * keeps the worktrees of a pull request in.
 */
function homeOf(folder: string): string {
  const root = repositoryOf(folder);
  const checkedOut = existsSync(join(root, ".git")) && readdirSync(root).some((name) => name !== ".git");
  return checkedOut ? root : folder;
}

/** What `list_sessions` says of a session whose folder is gone. */
const GONE =
  "It was moved or removed outside MoonVane, and what wasn't committed went with it. The session can't go on until the person";

function stateOf({ state, stoppedAt }: SessionInfo, working: boolean): SessionNow["state"] {
  // Claude Code can end while the process it ran in lives on.
  if (stoppedAt !== undefined) return "stopped";
  if (state !== "running") return state;
  return working ? "working" : "idle";
}

const runs = ({ state, stoppedAt }: SessionInfo) => state === "running" && stoppedAt === undefined;

/** How a message to a session says what let the coordinator send it. */
function saidUnder(allowed: ReturnType<Words["good"]>): SaidBy {
  if (!allowed.rule && allowed.answered !== undefined)
    return { who: "coordinator", label: "your answer", answered: allowed.answered };
  const { text: word, rule } = allowed;
  return { who: "coordinator", label: "decided without you", word, ...(rule ? { rule } : {}) };
}

/** Throws unless `allowed` opens a session marked done at `over`: that is the user's word, so only what they said since does. */
function mayOpen(name: string, over: number | undefined, allowed: ReturnType<Words["good"]>): void {
  if (over !== undefined && !allowed.rule && allowed.saidAt > over) return;
  throw new Error(
    `${name} was marked done after that, so only something the person says now opens it again. If they should choose, ask them with ask_user.`,
  );
}

/** What the message that takes decision `id` back goes to its session as. */
const backOf = (id: string) => `${id}-back`;

/** On one line and without marks no one sees, which can make a text read as another than it is. */
const plainLine = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .replace(/[\p{Cc}\p{Cf}]/gu, "")
    .trim();

/** What a text says without its marks and capitals, which a quote of it may not have kept. */
const saidIn = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function checkedWords(checked: Checked): string {
  if (checked.tests === "passed") return `${checked.count} tests passed after its last edit`;
  if (checked.tests === "failed") return "its last test run failed";
  if (checked.tests === "ran") return "tests ran after its last edit, and their output doesn't say how they went";
  return "no tests ran after its last edit";
}

export const counted = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function leftWords({ commits, files, noRemote }: FolderLeft): string {
  const left = [
    ...(commits > 0 ? [`${counted(commits, "commit")} not pushed`] : []),
    ...(files > 0 ? [`${counted(files, "file")} not committed`] : []),
  ];
  if (noRemote) return `${left[0] ?? "nothing left to commit"}, and no remote to push to`;
  return left.join(", ") || "nothing left to commit or push";
}

const cut = (text: string) => (text.length > LAST_ANSWER ? `${text.slice(0, LAST_ANSWER - 1)}…` : text);

/** Claude's last words in a stored conversation, cut to `LAST_ANSWER`; null when it has said nothing. */
export function lastAnswerOf(messages: readonly UIMessage[]): string | null {
  const text = messages
    .filter((m) => m.role === "assistant")
    .flatMap((m) => m.parts.flatMap((p) => (p.type === "text" && p.content.trim() ? [p.content.trim()] : [])))
    .at(-1);
  return text === undefined ? null : cut(text);
}

/**
 * Whether nothing more goes to a session. One done by its own word with commits that aren't pushed can still be written
 * to, such as to rebase on another, and your words for the work last as long (decision 0084). Until its folder is read,
 * as after a launch, it may have some.
 */
const isOver = (s: SessionInfo): boolean =>
  s.done === true && (s.doneByClaude === undefined || (s.workLeft?.files === 0 && s.workLeft.commits === 0));

/** What the session last told its coordinator, in a stored conversation; null when that holds no report. */
function lastReportOf(messages: readonly UIMessage[]): Report | null {
  const report = messages
    .flatMap((m) => m.parts.flatMap((p) => (p.type === "tool-call" && p.name === REPORT_TOOL ? [p.input] : [])))
    .flatMap((input) => reportOf(input) ?? [])
    .at(-1);
  if (!report) return null;
  return { ...report, done: cut(report.done), left: cut(report.left), learned: cut(report.learned) };
}

/** After "It starts once": what a queued session waits for, and by which of the person's numbers. */
function waitText(wait: Wait, limits: Limits): string {
  if (wait.for === "place")
    return `one of your sessions is done: the person has ${counted(limits.sessions, "session")} run at a time`;
  if (wait.for === "day")
    return `the day ends: you and your sessions spent $${wait.spent} today, and the person lets no new session start at $${limits.dollars} a day or more`;
  const { used, resetsAt } = wait.window;
  return `the 5-hour window resets at ${timeOf(resetsAt, Date.now())}: that is at ${used}%, and the person lets no new session start at ${shareNow(limits)}% or more`;
}

const YOU_OWN = "You own ";

/** What a session is told first: its brief, the paths to keep to, which nothing else holds it to, to commit and to report. */
const briefOf = ({ brief, owns, uncommitted, phases }: ProposedSession) => {
  if (phases)
    return `${brief.trim()}\n\n${YOU_OWN}${owns.trim()}: change nothing else, and push nothing. The work runs in ${phases.length} phases, each in a session of its own, and you do only the first. Report when you are stuck, not when your phase is done.`;
  const commits = uncommitted
    ? "Leave your work uncommitted"
    : "Commit your work on this branch once it is finished, unless you were told not to above";
  return `${brief.trim()}\n\n${YOU_OWN}${owns.trim()}: change nothing else. ${commits}, and push nothing. Report when you are done or stuck.`;
};

/** The plan `session` runs, with what holds for all of its phases: each later one knows only this and the handoffs. */
function planToRun({ name, brief, owns, uncommitted, phases }: ProposedSession): PlanToRun | undefined {
  if (!phases) return undefined;
  const end = "Report when the last phase is done, or when you are stuck.";
  const goal = `${brief.trim()} ${YOU_OWN}${owns.trim()}: change nothing else, and push nothing. ${end}`;
  return { draft: { name, goal, phases }, commits: !uncommitted };
}

/** The brief in a session's stored conversation, without what MoonVane put under it; empty when it is no longer there. */
export function briefIn(messages: readonly UIMessage[]): string {
  const first = messages.find((m) => {
    const by = m.metadata?.[SAID_FLAG] as SaidBy | undefined;
    return by?.who === "coordinator" && by.label === "brief";
  });
  const text = first?.parts.map((p) => (p.type === "text" ? p.content : "")).join("") ?? "";
  const end = text.lastIndexOf(`\n\n${YOU_OWN}`);
  return end < 0 ? text : text.slice(0, end);
}

/** `session` with the pictures `leftOut` doesn't name. */
function without({ images = [], ...session }: ProposedSession, leftOut: readonly number[]): ProposedSession {
  const left = images.filter((number) => !leftOut.includes(number));
  return left.length > 0 ? { ...session, images: left } : session;
}

const isNumbers = (v: unknown): v is number[] => Array.isArray(v) && v.every((n) => typeof n === "number");

/** Throws when `session` has something missing or too long to say. */
function checkWhole(session: ProposedSession): void {
  for (const field of ["name", "brief", "branch", "owns"] as const)
    if (!session[field].trim()) throw new Error(`${session.name.trim() || "A session"} has no ${field}.`);
  if (briefOf(session).length > MESSAGE_CHARS)
    throw new Error(`${session.name}: its brief is longer than the ${MESSAGE_CHARS} characters a message may have.`);
  if (!session.phases) return;
  try {
    planMarkdown({ name: session.name, goal: null, phases: session.phases });
  } catch (err) {
    throw new Error(`${session.name}: ${errorOf(err)}.`);
  }
}

export class Coordinators {
  #deps: CoordinatorsDeps;
  /** The proposal of each coordinator that waits for one, by the coordinator's id. Only `startProposal` starts any. */
  #proposals = new Map<string, Proposal>();
  /** Each question a coordinator put to the user itself, by its card's id, with the word they made of it by answering. */
  #questions = new Map<string, { by: string; question: string; word?: ReturnType<Words["answered"]> }>();
  /** How many processes of each coordinator have ended: the next one counts its calls from 1 again. */
  #ended = new Map<string, number>();
  /** The places each coordinator's sessions have taken whose worktrees are being made, by the coordinator's id. */
  #making = new Map<string, number>();
  /** The queued sessions whose worktrees are being made. */
  #leaving = new Set<string>();
  /** Each coordinator's open sessions, and since when nothing may have been left to do in those that were open before. */
  #open = new Map<string, { ids: readonly string[]; over: number }>();

  constructor(deps: CoordinatorsDeps) {
    this.#deps = deps;
  }

  /** The coordinator of the repository `folder` is in; null while it has none. */
  of(folder: string): SessionInfo | null {
    const repository = repositoryIn(folder);
    return (
      this.#sessions()
        .list()
        .find((s) => s.coordinator && foldersOf(s).some((f) => repositoryIn(f) === repository)) ?? null
    );
  }

  /**
   * You added `picked` in the strip over coordinator `id`: it works in the repository of that folder too from now on.
   * Rejects with why it may not. Only the window asks for it: it widens where the coordinator may propose sessions, so there
   * is no tool for it.
   */
  async addFolder(id: string, picked: string): Promise<void> {
    if (!inGit(picked))
      throw new Error(`${basename(picked)} isn't in a git checkout, so no session can get a worktree there.`);
    const repository = await treesOf(picked);
    // Read after git answered: another coordinator can have come to this repository meanwhile.
    const { folders } = this.#coordinator(id);
    const there = folders.find((folder) => repositoryIn(folder) === repository);
    if (there !== undefined) throw new Error(`This coordinator works in ${basename(there)} already.`);
    const folder = homeOf(picked);
    if (this.of(picked))
      throw new Error(
        `${basename(folder)} has a coordinator of its own. Archive that one first, or write to it there.`,
      );
    this.#sessions().addFolder(id, folder);
  }

  /**
   * The id of the coordinator of `folder`'s repository, once it runs: the one it has or a new one. The sessions it starts
   * from now on start with `startsWith`. `item` is the one home named in the message that comes next.
   */
  async start(
    folder: string,
    startsWith: StartsWith,
    item: SessionItem | null = null,
    provider?: ProviderId,
  ): Promise<string> {
    const id = await this.#running(folder, startsWith, provider);
    if (item) this.#deps.words.named(this.#sessions().linkOf(id), item);
    return id;
  }

  async #running(folder: string, startsWith: StartsWith, provider?: ProviderId): Promise<string> {
    const open = this.of(folder);
    if (!open) {
      const cwd = homeOf(folder);
      return this.#sessions().start(
        cwd,
        null,
        null,
        `Coordinator · ${basename(cwd)}`,
        null,
        null,
        null,
        startsWith,
        [],
        provider,
      );
    }
    try {
      await this.#sessions().ensureRunning(open.id);
      this.#startWith(open.id, startsWith);
      return open.id;
    } catch (err) {
      if (this.of(folder)?.id === open.id) throw err;
    }
    // It was being archived: the message is for a new one.
    return this.#running(folder, startsWith, provider);
  }

  /** Coordinator `id` starts its sessions with `startsWith` from now on, and a proposal that waits for you says so. */
  #startWith(id: string, startsWith: StartsWith): void {
    const { mode, model } = this.#coordinator(id).coordinator;
    if (mode === startsWith.mode && model === startsWith.model) return;
    this.#sessions().setStartsWith(id, startsWith);
    const proposal = this.#proposals.get(id);
    if (!proposal) return;
    proposal.card = { ...proposal.card, ...startsWith };
    this.#show(id, proposal);
  }

  /**
   * The user pressed Start on proposal `cardId` of coordinator `id`: starts its sessions with `briefs`, one each in the
   * card's order, without the pictures `leftOut` names for each and with the `phases` each runs in. False when it doesn't wait for that any more, or
   * either isn't its. What then goes wrong is on the card, which stays open.
   */
  startProposal(id: string, cardId: string, briefs: unknown, leftOut: unknown = [], phases: unknown = []): boolean {
    const proposal = this.#proposals.get(id);
    if (!proposal || proposal.card.id !== cardId || proposal.card.starting) return false;
    const { problem: _, ...card } = proposal.card;
    const texts = Array.isArray(briefs) ? briefs.filter((b) => typeof b === "string") : [];
    if (texts.length !== card.sessions.length) return false;
    // A start that lost what you took out would send it after all.
    if (!Array.isArray(leftOut) || !leftOut.every(isNumbers)) return false;
    if (leftOut.length > 0 && leftOut.length !== card.sessions.length) return false;
    const inPhases = Array.isArray(phases) ? phases.map(draftPhasesOf) : [null];
    if (inPhases.includes(null) || (inPhases.length > 0 && inPhases.length !== card.sessions.length)) return false;
    const sessions = card.sessions.map((s, i) => ({
      ...without(s, leftOut[i] ?? []),
      brief: texts[i] ?? s.brief,
      ...(s.phases && { phases: inPhases[i] ?? s.phases }),
    }));
    // The window has no Start then either: with one phase it would be no plan.
    if (sessions.some((s) => s.phases && s.phases.length < 2)) return false;
    proposal.card = { ...card, sessions, starting: true };
    this.#show(id, proposal);
    void this.#start(id, proposal);
    return true;
  }

  /** Proposal `cardId` of coordinator `id` was cancelled, or with no `cardId` its process ended: nothing starts. */
  drop(id: string, cardId?: string): void {
    if (cardId === undefined) {
      this.#ended.set(id, this.#endedOf(id) + 1);
      for (const [card, { by }] of this.#questions) if (by === id) this.#questions.delete(card);
    }
    const proposal = this.#proposals.get(id);
    if (!proposal || (cardId !== undefined && proposal.card.id !== cardId)) return;
    this.#proposals.delete(id);
    // One whose worktrees are being made answers once they are gone again.
    if (!proposal.card.starting) proposal.reply({ error: NOTHING_STARTED });
  }

  /** What coordinator `id` may decide without the user, for its Rules page. */
  rules(id: string): Rules {
    const { link, folders } = this.#coordinator(id);
    // Nothing is kept of one without a link: no message to it has come through yet.
    return this.#deps.words.rules(
      link ?? "",
      folders.map((folder) => ({ folder, repository: repositoryIn(folder) })),
    );
  }

  /**
   * The user adds a standing rule for the repository of `folder`, one of coordinator `id`'s, or removes one from there.
   * Only the window asks for these: no tool of a coordinator's reaches them.
   */
  addRule(id: string, folder: string, text: string): void {
    this.#deps.words.addRule(this.#repositoryOf(id, folder), text);
  }

  removeRule(id: string, folder: string, rule: string): void {
    this.#deps.words.removeRule(this.#repositoryOf(id, folder), rule);
  }

  /** The repository of `folder`, which has to be one of coordinator `id`'s. */
  #repositoryOf(id: string, folder: string): string {
    if (!this.#coordinator(id).folders.includes(folder)) throw new Error(`This coordinator doesn't work in ${folder}.`);
    return repositoryIn(folder);
  }

  /**
   * The done mark a message to `session` has to come after; null for none. Until Claude has what took a mark off, it can
   * still come back, so what follows that needs as good a word.
   */
  #markOf(session: SessionInfo, name: string): { at: number | undefined } | null {
    if (!isOver(session)) {
      const at = this.#sessions().openedFrom(session.id);
      return at === undefined ? null : { at };
    }
    if (!runs(session)) throw new Error(`${name} isn't running, so it didn't get the message.`);
    return { at: session.doneAt ?? session.doneByClaude };
  }

  /**
   * What the session of decision `id` does now, when it is in a turn and has that message: the user is asked what
   * happens to the turn before anything is taken back. Null when there is nothing to ask.
   */
  async atWork(id: string): Promise<AtWork | null> {
    const { back, got, session: link } = this.#decision(id).decision;
    // One Claude hasn't got is withdrawn, whatever else its session works on.
    if (back || got === null) return null;
    const works = () => {
      const session = this.#sessions()
        .list()
        .find((s) => s.link === link);
      return session && this.#sessions().working(session.id) ? session : null;
    };
    const session = works();
    if (!session) return null;
    const commits = got
      ? await doneSince(session.cwd, got.at).then(
          (done) => done.commits,
          (err: unknown) => {
            this.#deps.failed(session.id, err);
            return null;
          },
        )
      : null;
    // The turn may have ended while they were counted.
    const { activeAt: since, turns = 0 } = works() ?? {};
    return since === undefined ? null : { since, first: got !== undefined && turns - got.turns <= 1, commits };
  }

  /** Decision `id` and whose it is. */
  #decision(id: string) {
    const found = this.#deps.words.decision(id);
    if (!found) throw new Error("MoonVane has no such decision.");
    return found;
  }

  /**
   * The user takes decision `id` back: its word ends, and its session is told that the message no longer stands. Only
   * the window asks for this, never a coordinator. It is kept first, so after a quit the session is still told, once it
   * runs again. Again on the same one does nothing. The turn its session is in goes on to its
   * end, unless it is to `stop`.
   */
  takeBack(id: string, stop = false): void {
    const { words } = this.#deps;
    const { coordinator, decision } = this.#decision(id);
    if (decision.back) return;
    const list = this.#sessions().list();
    const session = list.find((s) => s.link === decision.session);
    // It waits in the process it was sent to, and went with that when the process ended.
    const lost = decision.got === null && !(session && runs(session) && session.startedAt <= decision.at);
    const stops = stop && !lost && session && this.#sessions().working(session.id);
    words.takeBack(id, { told: lost ? "never" : "waits", ...(stops ? { stopped: true } : {}) });
    if (session && !lost) {
      this.#tellBack(session, (d) => d.id === id);
      void this.#countSince(session, id);
    }
    const by = list.find((s) => s.link === coordinator);
    if (by) this.#deps.tookBack(by.id);
  }

  /**
   * Tells `session`, if it runs, that those of its messages that `which` wants no longer stand. Its host withdraws one
   * that Claude hasn't got yet.
   */
  #tellBack(session: SessionInfo, which: (one: TookBack) => boolean): void {
    if (!runs(session)) return;
    for (const { id, text, back } of this.#deps.words.tookBack(which)) {
      const instead = { type: "say", ...noLongerStands(text, back.at), id: backOf(id) } as const;
      this.#sessions().send(session.id, { type: "unsay", id, instead, ...(back.stopped ? { stop: true } : {}) });
    }
  }

  /** Counts what `session` did since Claude got the message of decision `id`, for as long as that is still to be told. */
  async #countSince({ id: session, cwd, turns = 0 }: SessionInfo, id: string): Promise<void> {
    const { words, failed } = this.#deps;
    const of = () => words.decision(id)?.decision;
    const { got, back } = of() ?? {};
    if (got === null) return;
    if (!got) {
      words.noteBack(id, { since: null });
      return;
    }
    const since = await doneSince(cwd, got.at).then(
      (done) => ({ turns: turns - got.turns, ...done }),
      (err: unknown) => {
        failed(session, err);
        return null;
      },
    );
    // It was told meanwhile, and what it did until then is being counted.
    if (of()?.back?.told === back?.told) words.noteBack(id, { since });
  }

  /** What session `id`'s host says of the messages it was sent. */
  #heardOf(id: string, msg: HostMsg): void {
    const { words } = this.#deps;
    const session = this.#sessions()
      .list()
      .find((s) => s.id === id);
    if (!session?.link) return;
    // One that ran on through a restart of MoonVane says it again, and still has all it was sent.
    if (msg.type === "ready" && !this.#sessions().repeating) {
      const owed = (d: TookBack) => d.session === session.link && d.back.told === "waits";
      // What waited in an earlier process went with it.
      for (const d of words.tookBack((one) => owed(one) && one.got === null)) words.noteBack(d.id, { told: "never" });
      words.openedNothing((d) => d.session === session.link && d.got === null);
      this.#tellBack(session, owed);
    }
    if (msg.type === "withdrawn") words.noteBack(msg.id, { told: "never" });
    if (msg.type !== "said" || msg.id === undefined) return;
    const [taken] = words.tookBack((d) => backOf(d.id) === msg.id);
    if (!taken) {
      words.got(msg.id, session.turns ?? 0);
      return;
    }
    words.noteBack(taken.id, { told: "told" });
    this.#sessions().waitsForWord(session.id);
    void this.#countSince(session, taken.id);
  }

  /**
   * A question coordinator `id` put to the user itself, and their answer, which becomes a word here: of what main saw
   * on that card, and not of anything the coordinator says of it.
   */
  #heardQuestion(id: string, msg: Extract<HostMsg, { type: "card" | "card-closed" }>): void {
    if (msg.type === "card") {
      const isIts = this.#sessions()
        .list()
        .some((s) => s.id === id && s.coordinator);
      const [first] = msg.card.kind === "question" ? msg.card.questions : [];
      if (isIts && first) this.#questions.set(msg.card.id, { by: id, question: first.question });
      return;
    }
    const asked = this.#questions.get(msg.id);
    if (asked?.by !== id) return;
    const answers =
      msg.outcome && "answer" in msg.outcome && "answers" in msg.outcome.answer && msg.outcome.answer.answers;
    const answer = answers && answers[asked.question];
    if (answer) asked.word = this.#deps.words.answered(this.#sessions().linkOf(id), asked.question, answer);
    else this.#questions.delete(msg.id);
  }

  /** What the user answered to question `card` of coordinator `id`, once, and the word it is. */
  #answerTo(id: string, card: string): Record<string, unknown> {
    const asked = this.#questions.get(card);
    if (asked?.by !== id || !asked.word) throw new Error("The person gave no answer to that question of yours.");
    this.#questions.delete(card);
    const { id: word, quote: answer, saidAt } = asked.word;
    return { answeredAt: saidAt, word, answer };
  }

  /** A message from session `id`'s host. What the user typed to a coordinator or answered it is all its words can come from. */
  heard(id: string, msg: HostMsg): void {
    if (msg.type === "card" || msg.type === "card-closed") this.#heardQuestion(id, msg);
    if (["ready", "said", "withdrawn"].includes(msg.type)) this.#heardOf(id, msg);
    if (msg.type !== "sent" && msg.type !== "rewound") return;
    const list = this.#sessions().list();
    if (!list.find((s) => s.id === id)?.coordinator) return;
    const link = this.#sessions().linkOf(id);
    if (msg.type === "sent") {
      this.#deps.words.typed(link, msg.text);
      if (msg.images) this.#deps.pictures.add(link, msg.images, ownPart(msg.text));
    } else this.#deps.words.rewound(link, msg.left, msg.removed);
    this.follow(this.#sessions().list());
  }

  /**
   * The sessions as they are now: a coordinator's words end once nothing more goes to any of its own, and the queue
   * moves up when one of them is done or gone. One whose message was lost on the way is still to get it.
   */
  follow(list: readonly SessionInfo[]): void {
    const known = list.flatMap((s): [string, number | null][] => {
      if (!s.coordinator || s.link === undefined) return [];
      // One that handed its work on is over with it, unless a message is on its way to it.
      const goesOn = new Set(worksOf(list, s.id).filter((one) => !isOver(one)));
      const toGet = (one: SessionInfo) => one.unheard || this.#sessions().openedFrom(one.id) !== undefined;
      const open = list.filter((one) => one.startedBy === s.id && (goesOn.has(one) || toGet(one))).map((one) => one.id);
      const was = this.#open.get(s.id);
      const ended = was?.ids.filter((id) => !open.includes(id)).map((id) => this.#overAt(id, list)) ?? [];
      const over = Math.max(was?.over ?? 0, ...ended);
      if (open.length > 0) {
        this.#open.set(s.id, { ids: open, over });
        return [[s.link, null]];
      }
      this.#open.delete(s.id);
      return [[s.link, was ? over : Date.now()]];
    });
    for (const id of list.flatMap((s) => s.unheard ?? [])) this.#deps.words.openedNothing((d) => d.id === id);
    this.#deps.words.follow(new Map(known), new Set(list.flatMap((s) => s.link ?? [])));
    const coordinators = new Set(list.flatMap((s) => (s.coordinator ? (s.link ?? []) : [])));
    this.#deps.pictures.follow(coordinators, this.#sessions().waitingPictures());
    this.startWaiting();
  }

  /**
   * Since when nothing may have been left to do in session `id`, which is over. A push is seen only at the next read of
   * the folder, and what the user types between the two is about what comes after it.
   */
  #overAt(id: string, list: readonly SessionInfo[]): number {
    const { doneAt, doneByClaude } = list.find((s) => s.id === id) ?? {};
    return doneByClaude === undefined ? (doneAt ?? Date.now()) : Math.max(doneByClaude, this.#sessions().hadWorkAt(id));
  }

  /** Starts the queued sessions there is a place for now, oldest first. For each change of the sessions or a limit. */
  startWaiting(): void {
    const list = this.#deps.sessions()?.list() ?? [];
    for (const { id } of list.filter((s) => s.coordinator)) {
      const next = queueOf(list, id).filter((s) => !this.#leaving.has(s.id));
      for (const session of next.slice(0, this.#freeOf(id))) void this.#leaveQueue(id, session);
      this.#refresh(id);
    }
  }

  /** Has a proposal of coordinator `id` that waits for you say what would wait if you pressed Start now. */
  #refresh(id: string): void {
    const proposal = this.#proposals.get(id);
    if (!proposal || proposal.card.starting) return;
    const { atATime, spentToday, waitsUntil, ...card } = proposal.card;
    const words = this.#waitWords(id, card.sessions.length);
    if (words.atATime === atATime && words.spentToday === spentToday && words.waitsUntil === waitsUntil) return;
    proposal.card = { ...card, ...words };
    this.#show(id, proposal);
  }

  /** Whether coordinator `id` runs on a provider subject to Claude's 5-hour subscription window. */
  #usesRateLimits(id: string): boolean {
    const provider =
      this.#sessions()
        .list()
        .find((s) => s.id === id)?.provider ?? "claude";
    return capabilitiesFor(provider).rateLimits;
  }

  /** How many more sessions of coordinator `id` may start now. */
  #freeOf(id: string): number {
    const limits = this.#deps.limits();
    const paused = this.#usesRateLimits(id) ? pausedBy(limits) : null;
    const held = paused !== null || spentUpBy(this.#sessions().list(), id, limits) !== null;
    return held ? 0 : this.#roomOf(id);
  }

  /** How many more of them may run at a time. */
  #roomOf(id: string): number {
    const taken = openOf(this.#sessions().list(), id).length + (this.#making.get(id) ?? 0);
    return Math.max(0, this.#deps.limits().sessions - taken);
  }

  /** Holds `places` for coordinator `id`, or with a number below 0 gives them back. */
  #hold(id: string, places: number): void {
    this.#making.set(id, (this.#making.get(id) ?? 0) + places);
  }

  /** Starts a queued session of coordinator `id` in a new worktree. Why it can't is on its row, and the next one goes. */
  async #leaveQueue(id: string, { id: session, cwd, title, branch }: SessionInfo): Promise<void> {
    this.#hold(id, 1);
    this.#leaving.add(session);
    const waits = () =>
      this.#sessions()
        .list()
        .some((s) => s.id === session);
    const wanted = { name: title ?? "The session", folder: cwd, branch: branch?.name ?? "" };
    const made = await this.#deps.worktrees
      .make([wanted], () => {
        if (!waits()) throw new Error("It was archived.");
      })
      .then(
        ([tree]) => tree?.folder ?? "",
        // Its row and the coordinator's fact name it already.
        (err: unknown) => ({ error: errorOf(err).replace(`${wanted.name}: `, "") }),
      );
    this.#leaving.delete(session);
    this.#hold(id, -1);
    if (!waits()) return this.startWaiting();
    if (typeof made !== "string") {
      this.#sessions().noteCantStart(session, made.error);
      this.#deps.leftQueue(session, made.error);
      return;
    }
    await this.#sessions()
      .startQueued(session, made)
      .then(
        () => this.#deps.leftQueue(session),
        (err: unknown) => this.#deps.leftQueue(session, errorOf(err)),
      );
  }

  /** Answers call `ask` of session `id`, with why when it can't. A proposal's waits for the user, with its card open. */
  async answer(id: string, ask: number, call: CoordinateCall, shown?: string): Promise<void> {
    const ended = this.#endedOf(id);
    const reply: Reply = (answer) => {
      // The process that asked is gone, and call `ask` of the one in its place is another.
      if (this.#endedOf(id) === ended) this.#sessions().send(id, { type: "coordinated", ask, ...answer });
    };
    try {
      if (call.tool === "start_sessions") await this.#propose(id, { ask, reply }, call.sessions, shown);
      else reply({ value: await this.#call(id, call) });
    } catch (err) {
      reply({ error: errorOf(err) });
    }
  }

  #endedOf(id: string): number {
    return this.#ended.get(id) ?? 0;
  }

  async #propose(
    id: string,
    asked: Omit<Proposal, "card">,
    wanted: readonly ProposedSession[],
    shown?: string,
  ): Promise<void> {
    const { folders } = this.#coordinator(id);
    const link = this.#sessions().linkOf(id);
    const onlyOne = () => {
      if (this.#proposals.has(id)) throw new Error("You already have a proposal that waits for the person.");
    };
    onlyOne();
    if (wanted.length === 0) throw new Error("A proposal needs a session.");
    const sessions = wanted.map((one) => {
      const images = [...new Set(one.images)];
      const w = { ...without({ ...one, images }, []), brief: this.#deps.words.withPaths(link, one.brief) };
      checkWhole(w);
      if (w.phases && w.phases.length < 2)
        throw new Error(
          `${w.name}: a plan has at least two phases. Leave \`phases\` out for work that one session does.`,
        );
      this.#picturesOf(link, w);
      const folder = folders.find((one) => onDisk(one) === onDisk(w.folder));
      if (folder !== undefined) return { ...w, folder };
      const yours =
        folders.length === 1 ? `your folder, which is ${folders[0]}` : `one of yours: ${folders.join(", ")}`;
      throw new Error(`${w.name}: ${w.folder} isn't ${yours}.`);
    });
    const ended = this.#endedOf(id);
    // Before the card: the person can't rename a branch on it, and the coordinator hears of a taken one only from here.
    // One that is shown already stays: Start says there what is in the way by now.
    if (shown === undefined) {
      this.#checkBranches(sessions);
      await this.#deps.worktrees.check(sessions);
    }
    // Its process ended meanwhile, so nobody waits for the card.
    if (this.#endedOf(id) !== ended) return;
    onlyOne();
    const card: ProposalCard = {
      ...{ id: shown ?? randomUUID(), kind: "proposal", ...this.#coordinator(id).coordinator, sessions },
      ...this.#thumbnails(link, sessions),
      ...(sessions.some((s) => s.phases) && { phaseEnd: this.#deps.phaseEnd() }),
      ...this.#waitWords(id, wanted.length),
    };
    const proposal = { ...asked, card };
    this.#proposals.set(id, proposal);
    this.#show(id, proposal);
  }

  /** The files of the pictures `session` of a proposal gets. Throws why it can't have one. */
  #picturesOf(link: string, { name, images = [] }: ProposedSession): string[] {
    try {
      return this.#deps.pictures.files(link, images);
    } catch (err) {
      throw new Error(`${name}: ${errorOf(err)}`);
    }
  }

  /** Each picture `sessions` name, once, as the card shows it. */
  #thumbnails(link: string, sessions: readonly ProposedSession[]): Pick<ProposalCard, "images"> {
    const numbers = [...new Set(sessions.flatMap((s) => s.images ?? []))];
    if (numbers.length === 0) return {};
    const shown = (number: number) =>
      this.#deps.pictures.files(link, [number]).map((file) => ({
        number,
        ...this.#deps.thumbnail(readPicture(file)),
      }));
    return { images: numbers.flatMap(shown) };
  }

  /** What a card says when not all `count` of its sessions start on Start: all they wait for, as `waitsFor` has it. */
  #waitWords(id: string, count: number): Pick<ProposalCard, "atATime" | "spentToday" | "waitsUntil"> {
    const limits = this.#deps.limits();
    const list = this.#sessions().list();
    const spent = spentUpBy(list, id, limits);
    const paused = this.#usesRateLimits(id) ? pausedBy(limits) : null;
    return {
      ...(count > this.#roomOf(id) - queueOf(list, id).length ? { atATime: limits.sessions } : {}),
      ...(spent === null ? {} : { spentToday: spent }),
      ...(paused ? { waitsUntil: paused.resetsAt } : {}),
    };
  }

  #show(id: string, { ask, card }: Proposal): void {
    this.#sessions().send(id, { type: "proposed", ask, card });
  }

  /** How many new sessions of coordinator `id` would start now, after those that wait already. */
  #placesFor(id: string): number {
    return Math.max(0, this.#freeOf(id) - queueOf(this.#sessions().list(), id).length);
  }

  /**
   * Throws when one of `wanted` can't have its branch beside that of a session queued in its repository: git doesn't
   * know of that one yet.
   */
  #checkBranches(wanted: readonly ProposedSession[]): void {
    const queued = this.#sessions()
      .list()
      .filter((s) => s.state === "queued")
      .map((s) => ({ ...s, repository: repositoryIn(s.cwd) }));
    for (const { name, branch, folder } of wanted) {
      const there = queued.filter((s) => s.repository === repositoryIn(folder));
      const other = there.find((s) => s.branch && inTheWay(s.branch.name, branch));
      if (!other) continue;
      const but = other.branch?.name === branch ? "" : `, which clashes with ${branch}`;
      throw new Error(
        `${name}: ${this.#deps.nameOf(other.id)} waits to start on the branch ${other.branch?.name}${but}.`,
      );
    }
  }

  /**
   * Starts what `proposal` of coordinator `id` shows now, each session in a new worktree, in the Mode and on the Model
   * kept with the coordinator, and tells the coordinator what started. Those there is no place for wait in the queue,
   * where each gets its worktree at its turn. When one can't have its worktree none is left,
   * and the card says why. One whose process then fails doesn't stop the others: it stays in the list with its brief,
   * where Restart tries again.
   */
  async #start(id: string, proposal: Proposal): Promise<void> {
    const { starting: _, ...card } = proposal.card;
    const dropped = () => this.#proposals.get(id) !== proposal;
    const places = Math.min(this.#placesFor(id), card.sessions.length);
    this.#hold(id, places);
    let made: { folder: string }[];
    try {
      for (const s of card.sessions) checkWhole(s);
      for (const s of card.sessions) this.#picturesOf(this.#sessions().linkOf(id), s);
      this.#checkBranches(card.sessions);
      const wanted = card.sessions.map(({ name, branch, folder }) => ({ name, branch, folder }));
      const stillWanted = () => {
        if (dropped()) throw new Error(NOTHING_STARTED);
      };
      made = await this.#deps.worktrees.make(wanted.slice(0, places), stillWanted, wanted.slice(places));
    } catch (err) {
      this.#hold(id, -places);
      if (dropped()) proposal.reply({ error: errorOf(err) });
      else {
        const { mode, model } = proposal.card;
        proposal.card = { ...card, mode, model, problem: errorOf(err) };
        this.#show(id, proposal);
      }
      this.startWaiting();
      return;
    }
    const startedAt = Date.now();
    // Nothing takes it back from here on: a Stop now ends the coordinator's turn and leaves its sessions.
    this.#proposals.delete(id);
    this.#sessions().send(id, { type: "started", id: card.id, start: card.sessions.map((s) => s.brief) });
    const starting = made.flatMap(({ folder }, i) => {
      const session = card.sessions[i];
      return session ? [this.#startIn(id, folder, session)] : [];
    });
    // They are listed now, and count by that.
    this.#hold(id, -places);
    const queued = card.sessions.slice(places).map((session) => this.#queue(id, session));
    const sessions = [...(await Promise.all(starting)), ...queued];
    // When, for the chat, which has the call and its result and no other time of it.
    proposal.reply({ value: { startedAt, sessions } });
  }

  #queue(id: string, session: ProposedSession): StartedSession {
    const { name, branch } = session;
    const pictures = this.#picturesOf(this.#sessions().linkOf(id), session);
    const queued = this.#sessions().queue(
      id,
      branch,
      name,
      briefOf(session),
      session.folder,
      pictures,
      planToRun(session),
    );
    const limits = this.#deps.limits();
    const waits = waitsFor(this.#sessions().list(), id, queued, limits).map((wait) => waitText(wait, limits));
    return {
      ...{ name, branch, id: this.#sessions().linkOf(queued) },
      queued: `It starts once ${waits.join("; and once ")}.`,
    };
  }

  async #startIn(id: string, folder: string, session: ProposedSession): Promise<StartedSession> {
    const { name, branch } = session;
    try {
      const pictures = this.#picturesOf(this.#sessions().linkOf(id), session);
      const started = await this.#sessions().startFor(
        ...([id, folder, name, briefOf(session), session.folder, pictures, planToRun(session)] as const),
      );
      return { name, folder, branch, id: this.#sessions().linkOf(started) };
    } catch (err) {
      return { name, folder, branch, error: errorOf(err) };
    }
  }

  /** The notes of coordinator `id` on each of its repositories, for its Notes page. */
  notes(id: string): FolderNotes[] {
    return this.#coordinator(id).folders.map((folder) => {
      try {
        return { folder, ...this.#deps.notes.of(repositoryIn(folder)) };
      } catch (err) {
        // The notes on the other repositories can still be read.
        return { folder, subjects: [], unread: [errorOf(err)] };
      }
    });
  }

  /**
   * The user writes a note on the repository of `folder`, one of coordinator `id`'s, rewords one or removes one there.
   * Only the window asks for these: a coordinator adds with `write_note`, and no tool of its changes or removes.
   */
  addNote(id: string, folder: string, subject: string, text: string): void {
    this.#deps.notes.add(this.#repositoryOf(id, folder), { subject, text, from: null });
  }

  editNote(id: string, folder: string, note: string, text: string): string {
    return this.#deps.notes.edit(this.#repositoryOf(id, folder), note, text);
  }

  removeNote(id: string, folder: string, note: string): void {
    this.#deps.notes.remove(this.#repositoryOf(id, folder), note);
  }

  /** What session `id` is told of its repository's notes before its brief; null when a coordinator didn't start it, or there are none. */
  notesFor(id: string): string | null {
    const session = this.#sessions()
      .list()
      .find((s) => s.id === id);
    return session?.startedBy === undefined ? null : indexFor(this.#deps.notes.of(repositoryIn(session.cwd)));
  }

  /**
   * The notes a coordinator has on each of its repositories, with the folder, and those on its own repository for a
   * session one started. No call says which repository, so none reads another's.
   */
  #readNotes(id: string, subject: string | undefined): Record<string, unknown> {
    const session = this.#sessions()
      .list()
      .find((s) => s.id === id);
    if (!session || (!session.coordinator && session.startedBy === undefined))
      throw new Error("Only a coordinator and the sessions it started read its notes.");
    const read = session.coordinator
      ? this.notes(id).map(({ folder, ...notes }) => ({ where: { folder }, ...notes }))
      : [{ where: {}, ...this.#deps.notes.of(repositoryIn(session.cwd)) }];
    const subjects = read.flatMap((one) => one.subjects.map((s) => ({ ...s, where: one.where })));
    const unread = read.flatMap((one) => one.unread);
    if (subject === undefined)
      return {
        subjects: subjects.map(({ name, notes, where }) => ({ subject: name, notes: notes.length, ...where })),
        ...(unread.length > 0 ? { unread } : {}),
      };
    const wanted = subject.normalize("NFC").trim().toLowerCase();
    const found = subjects.filter((s) => s.name.toLowerCase() === wanted);
    const [first] = found;
    if (!first) {
      const names = [...new Set(subjects.map((s) => s.name))].join(", ");
      throw new Error(
        [
          `There are no notes on “${subject}”. ${names ? `The subjects are: ${names}.` : "There are none yet."}`,
          ...(unread.length > 0 ? [`These files can't be read: ${unread.join("; ")}.`] : []),
        ].join(" "),
      );
    }
    const lines = found.flatMap(({ notes, where }) =>
      notes.map(({ text, from, at }) => ({ note: text, session: from, at, ...where })),
    );
    return { subject: first.name, notes: lines };
  }

  async #call(id: string, call: Exclude<CoordinateCall, Call<"start_sessions">>): Promise<Record<string, unknown>> {
    if (call.tool === "read_notes") return this.#readNotes(id, call.subject);
    const { folders } = this.#coordinator(id);
    const repositories = folders.map(repositoryIn);
    /** Its folder's repository, also of a worktree that is gone. */
    const whose = ({ cwd }: SessionInfo) => repositories.find((one) => isTreeOf(one, cwd)) ?? repositoryIn(cwd);
    const others = this.#sessions()
      .list()
      .filter((s) => s.id !== id && repositories.includes(whose(s)));
    const other = (link: string): SessionInfo => {
      const session = others.find((s) => s.link === link);
      // The same words for one that is elsewhere: another repository's sessions are none of its business.
      if (!session)
        throw new Error(
          `No open session ${link} in ${folders.length === 1 ? "this repository" : "these repositories"}.`,
        );
      return session;
    };
    const { words } = this.#deps;
    switch (call.tool) {
      case "list_sessions":
        return { folders, sessions: await Promise.all(others.map((s) => this.#now(s, id))) };
      case "catch_up": {
        const asked = Date.now();
        const now = { folders, sessions: await Promise.all(others.map((s) => this.#now(s, id))) };
        // An answer that comes too late would count as heard, so then the wake tells it.
        if (Date.now() - asked > CATCH_UP_MS) return { news: null, now: null };
        const long = JSON.stringify(now).length;
        const fits = long <= CATCH_UP_CHARS / 2;
        const pictures = this.#deps.pictures.tell(this.#sessions().linkOf(id));
        const room = CATCH_UP_CHARS - (fits ? long : 0) - (pictures?.length ?? 0);
        return { news: this.#deps.catchUp(id, room), now: fits ? now : null, ...(pictures ? { pictures } : {}) };
      }
      case "read_session": {
        const session = other(call.id);
        const claude = this.#sessions().claudeSession(session.id);
        const messages = claude === null ? [] : await this.#deps.conversation(claude);
        return {
          ...(await this.#now(session, id)),
          lastAnswer: lastAnswerOf(messages),
          lastReport: lastReportOf(messages),
        };
      }
      case "note_word": {
        const { id: word, quote } = words.note(this.#sessions().linkOf(id), call.quote);
        return { word, quote };
      }
      case "list_words":
        return {
          words: words.list(this.#sessions().linkOf(id)).map(({ id: word, quote, saidAt, ended, question }) => ({
            ...{ word, quote, saidAt, good: ended === null },
            ...(question === undefined ? {} : { answers: question }),
            ...(ended ? { ended: ended.why } : {}),
          })),
          standingRules: this.rules(id).standing.map(({ id: word, folder, text: rule }) => ({ word, rule, folder })),
        };
      case "write_note": {
        const { subject, line: text } = call;
        const session = other(call.session);
        this.#deps.notes.add(whose(session), { subject, text, from: this.#deps.nameOf(session.id) });
        return this.#readNotes(id, undefined);
      }
      case "message_session":
        return this.#message(id, other(call.session), call);
      case "pass_on":
        return this.#passOn(id, other(call.session), call);
      case "ask_user":
        return this.#answerTo(id, call.card);
    }
  }

  /**
   * Sends `session` a message of coordinator `id`'s, which no card asks the user about. So all that lets it is checked
   * here: the session is one it started and still open, the word is a good one of its own or a standing rule of the
   * repository that session works in, and the log has the message before the session does. Nothing here waits, so what
   * was checked still holds when it is sent.
   */
  #message(id: string, session: SessionInfo, call: Call<"message_session">): { decision: string; at: number } {
    const name = this.#deps.nameOf(session.id);
    if (session.startedBy !== id) throw new Error(`You didn't start ${name}, so only the person writes to it.`);
    const limits = this.#deps.limits();
    if (atItsLimit(session, limits))
      throw new Error(
        `${name} has run ${counted(session.turns ?? 0, "turn")}, and the person lets you write to a session only until it has run ${limits.turns}. Only they write to it now.`,
      );
    if (!call.word.trim())
      throw new Error(
        "Every message needs a word: note_word makes one from what the person typed to you, ask_user from what they answer, or a standing rule's id from list_words.",
      );
    const { words } = this.#deps;
    const own = this.#sessions().linkOf(id);
    const text = words.withPaths(own, call.text.trim());
    const summary = call.summary.replace(/\s+/g, " ").trim();
    if (!text) throw new Error("The message is empty.");
    if (text.length > MESSAGE_CHARS)
      throw new Error(`The message is longer than the ${MESSAGE_CHARS} characters one may have.`);
    if (!summary) throw new Error("The message has no summary, which tells the person what you sent and why.");
    const where = {
      repository: repositoryIn(session.cwd),
      others: this.#coordinator(id).folders.map(repositoryIn),
    };
    const allowed = words.good(own, where, call.session, call.word.trim());
    const { id: word, text: under, rule } = allowed;
    const mark = this.#markOf(session, name);
    if (mark) mayOpen(name, mark.at, allowed);
    const sending = {
      ...{ session: call.session, text, summary, word },
      ...(rule ? { rule: under } : {}),
      ...(isOver(session) ? { opened: true as const } : {}),
    };
    const { id: decision, at } = words.decide(own, sending);
    if (this.#sessions().say(session.id, text, saidUnder(allowed), decision)) {
      if (mark) this.#sessions().openAgain(session.id, decision);
      return { decision, at };
    }
    words.undecide(own, decision);
    throw new Error(`${name} isn't running, so it didn't get the message.`);
  }

  /**
   * Leaves what `session` asks in its chat to the user, with what coordinator `id` says of it. Nothing goes to the
   * session, and the rule it suggests is a text for the user: only `addRule` makes one.
   */
  #passOn(id: string, session: SessionInfo, call: Call<"pass_on">): { question: string } {
    const name = this.#deps.nameOf(session.id);
    if (session.startedBy !== id)
      throw new Error(`You didn't start ${name}, so what it asks waits for the person already.`);
    if (session.done) throw new Error(`${name} is marked done, so nothing in it waits for an answer.`);
    if (!waitsForReply(session))
      throw new Error(
        `${name} asks nothing in its chat now, so there is nothing to pass on. If it is stuck on something the person has to choose, ask them with ask_user, then send it their answer with message_session.`,
      );
    // You may have answered since it was woken. It may quote the sentences before the question too.
    if (!saidIn(call.question).endsWith(saidIn(session.asked.question)))
      throw new Error(`${name} asks something else now: “${session.asked.question}”`);
    const why = this.#deps.words.withPaths(this.#sessions().linkOf(id), plainLine(call.why));
    const rule = plainLine(call.rule);
    if (!why) throw new Error("Say in `why` what no word and no rule covers.");
    for (const [what, text] of [
      ["why", why],
      ["rule", rule],
    ] as const)
      if (text.length > RULE_CHARS)
        throw new Error(`\`${what}\` has at most ${RULE_CHARS} characters, and this one has ${text.length}.`);
    this.#sessions().passOn(session.id, { why, rule: rule || null });
    return { question: session.asked.question };
  }

  /** Session `id`, when it is a coordinator: no other may use its tools. */
  #coordinator(id: string): { folders: string[]; link: string | undefined; coordinator: StartsWith } {
    const session = this.#sessions()
      .list()
      .find((s) => s.id === id);
    if (!session?.coordinator) throw new Error("Only a coordinator has these tools.");
    return { folders: foldersOf(session), link: session.link, coordinator: session.coordinator };
  }

  async #now(s: SessionInfo, asker: string): Promise<SessionNow> {
    const working = this.#sessions().working(s.id);
    return {
      id: this.#sessions().linkOf(s.id),
      name: this.#deps.nameOf(s.id),
      folder: s.cwd,
      startedByYou: s.startedBy === asker,
      ...(s.state === "queued" || s.folderGone || s.folderMaking
        ? { branch: s.branch?.name ?? null }
        : await branchOf(s.cwd)),
      state: stateOf(s, working || awaited(s.background).length > 0),
      ...(s.background && { stillRuns: s.background.map((t) => t.description) }),
      ...(s.state === "queued" && s.error !== undefined && { cantStart: `${s.error} Only the person can try again.` }),
      ...(s.folderGone && {
        folderGone: `${GONE} ${s.folderGone.lost ? "presses Make the folder again in it" : "puts it back and starts the session again"}.`,
      }),
      ...phaseOf(this.#deps.planOf(s.id)),
      ...this.#nextOf(s),
      task: taskOf(s),
      waits: this.#waitsOf(s),
      done: s.done === true,
      checked: s.done && s.checked ? checkedWords(s.checked) : null,
      left:
        s.workLeft === null || s.state === "queued" || s.folderGone || s.folderMaking
          ? null
          : leftWords(s.workLeft ?? { commits: 0, files: 0 }),
      ...pullOf(s.wayOut),
      ...(s.wayOut?.stays && { leftOut: true }),
    };
  }

  #nextOf(s: SessionInfo): Pick<SessionNow, "goesOnIn"> {
    const next = goesOnIn(s, this.#sessions().list());
    return next.id === s.id ? {} : { goesOnIn: this.#sessions().linkOf(next.id) };
  }

  #waitsOf({ id, asked }: SessionInfo): SessionNow["waits"] {
    return [...(this.#deps.cardWaits(id) ? ["card" as const] : []), ...(asked ? ["chat question" as const] : [])];
  }

  #sessions() {
    const sessions = this.#deps.sessions();
    if (!sessions) throw new Error("Sessions are not ready yet");
    return sessions;
  }
}

/** Claude Code names a session after the message that began it, which says nothing where that is a brief or a handoff. */
const taskOf = ({ startedBy, task }: SessionInfo) => (startedBy === undefined && task ? task : null);

/** Which phase of `plan` its session runs, and that the next one waits. */
function phaseOf(plan: PlanView | null): Pick<SessionNow, "phase"> {
  if (!plan) return {};
  const { phases, current, waits } = plan;
  const name = phases.find((p) => p.number === current)?.name;
  const at = [`${current}${phases.length > 0 ? ` of ${phases.length}` : ""}`, name].filter(Boolean).join(", ");
  return { phase: waits ? `${at}. The next phase waits until the person goes on with it` : at };
}

/** The open pull request Landing knows of for a session. It can miss one, such as before the host's list is read. */
const pullOf = (out: WayOut | undefined): Pick<SessionNow, "pull"> =>
  out?.pull ? { pull: `${numberOfKey(out.pull.key)}, ${out.pull.draft ? "a draft" : "ready for review"}` } : {};

/** The branch checked out in `cwd`. A folder git can't read, such as a removed worktree, still leaves the rest to tell. */
async function branchOf(cwd: string): Promise<Pick<SessionNow, "branch" | "branchError">> {
  if (!inGit(cwd)) return { branch: null };
  return git(cwd, ["branch", "--show-current"]).then(
    (out) => ({ branch: out.trim() || null }),
    (err: unknown) => ({ branch: null, branchError: errorOf(err) }),
  );
}
