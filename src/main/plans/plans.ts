// Plan runs, phase checks and handoffs (plan M4, decision 0017): one deep module owning `plans.json` in the profile,
// plan file watchers, phase-end checks and progression, handoff writing/editing/reading/starting, and History's past
// plan list with cached transcript tokens. No Electron import, so tests run it on real files and git repositories.

import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { access, readdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import type { Pull } from "@moonvane/azure-devops/protocol";
import { findTranscript, PROJECTS_ROOT, sessionCwd } from "@moonvane/core/cwd";
import {
  askSessionReadRequest,
  editedOutlineOf,
  type HandoffChecks,
  type HandoffOutline,
  handoffReadRequest,
  readHandoff,
} from "@moonvane/core/handoff";
import { antigravityHistorySession, SESSION_ID } from "@moonvane/core/history";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { type Plan, type PlanPhase, readPlan } from "@moonvane/core/plan";
import { isProviderId, type ProviderId } from "@moonvane/core/protocol";
import { isMarkedReadOnly, type ReadOnlyRequest, wrongForm } from "@moonvane/core/read-only";
import { numberOfKey } from "@moonvane/pulls/protocol";
import type { PlanNeed } from "../../shared/cards.js";
import { hasPhaseLeft } from "../../shared/plan-left.js";
import { repositoryOfTrust } from "../../shared/pull-trust.js";
import type { PhaseEnd } from "../../shared/settings.js";
import type { Log } from "../app/log.js";
import { modelOf, modeOf } from "../app/shell.js";
import { watchFile } from "../app/watch-file.js";
import { onDisk } from "../sessions/repository.js";
import type { SessionInfo, SessionItem, Sessions } from "../sessions/sessions.js";
import {
  answerOf,
  contextTokens,
  editHandoff,
  estimateTokens,
  handoffChecks,
  handoffReplyOf,
  midPhase,
  modifiedSinceBaseline,
  type PhaseBaseline,
  type PhaseNext,
  revertSinceBaseline,
  saveHandoff,
  snapshotWorkingTree,
  startFromHandoff,
  uncommittedCount,
  type WrittenHandoff,
} from "./handoffs.js";
import type { PhaseDone } from "./phase-checks.js";

/** A run as saved: the plan file, the folder its sessions run in, and the Claude Code session of each phase so far. */
type PlanRun = { file: string; cwd: string; phases: RanPhase[]; commitEachPhase?: boolean };
/**
 * A phase that ran: its Claude Code session, and once it wrote one, its handoff and the tokens the phase used.
 * `name`: the phase's heading name, so it keeps its identity when earlier phases are added or removed (optional in
 * older `plans.json` files).
 * `ended`: ticked or said done by Claude, so a handoff it wrote goes on to the next phase, not this one (HO4c).
 * `midPhase`: its handoff was written before that, so it lacks what the session did after.
 * `order` counts up over every run, so a session that ran several phases, even of several plans, goes on with its last.
 */
type RanPhase = {
  phase: number;
  name?: string;
  session: string;
  handoff?: string;
  midPhase?: true;
  tokens?: number | null;
  ended?: true;
  order?: number;
};

/** Result of checking Claude's `phase_done` call against the plan file's checkboxes. */
export type PhaseDoneOutcome =
  { ok: true; ended: boolean } | { ok: false; phase: number; name: string; file: string; open: string[] };

/** Result of `plan:stop`: archived right away when clean (or after choosing keep/revert), else pending the user's choice (PL15). */
export type StopPhaseResult =
  | { archived: true; files: string[]; reverted: boolean }
  | { archived: false; phase: number; fromPhase: number | null; files: string[] };

/**
 * A phase that finished before MoonVane was closed, with none after it (PL4). `handoff` is the one it saved, when only
 * the next phase's session was lost.
 */
export type PausedPlan = {
  handoff?: string;
  phase: number;
  name: string;
  nextPhase: number;
  nextName: string;
};

/**
 * What a session's plan strip shows: the plan file as the session's folder names it, its phases as the file has them
 * now, and the phase this session runs. `error` says why the file can't be read now; the phases are from the last
 * read that worked.
 */
export type PlanView = {
  file: string;
  /** The plan file's full path, which names its run: every phase's session shares it, whatever folder it runs in. */
  path: string;
  title: string | null;
  phases: { number: number; name: string; done: boolean }[];
  current: number;
  /** The phases that wrote a handoff: its file, tokens, and `midPhase` when written before the phase ended. */
  handoffs: { number: number; file: string; tokens: number | null; midPhase?: true }[];
  error: string | null;
  /** Set when the phase ended but MoonVane holds writing the handoff until queued user messages are answered. */
  holdingHandoff?: "queued";
  /** Set when the phase ended and the next one starts only once the user goes on with the plan. */
  waits?: true;
  /** Set when a relaunched session's phase finished while MoonVane was closed without writing a handoff. */
  paused?: PausedPlan;
};

/**
 * A plan run as History lists it (plan HO3b): the plan file as its folder names it, and each phase that ran, in order,
 * with the Claude Code session that ran it and how full that session's context was at its end: null when its
 * transcript doesn't say, and `tokensError` says why when it can't be read. `phases` counts the plan's phases; `error`
 * says why the plan file can't be read now, and the phases that ran then have no names.
 */
export type PastPlan = {
  file: string;
  path: string;
  cwd: string;
  title: string | null;
  phases: number;
  ran: {
    number: number;
    name: string | null;
    session: string;
    tokens: number | null;
    tokensError: string | null;
    /** The handoff this phase wrote, read from its file; null when it wrote none. */
    handoff: PastHandoff | null;
  }[];
  error: string | null;
};

/**
 * A phase's handoff as History shows it (HO3b): its file, the phase it hands to, about how many tokens it costs the
 * session that reads it, and its outline; or why the file can't be read now.
 */
export type PastHandoff =
  | { file: string; name: string; to: number | null; tokens: number; outline: HandoffOutline }
  | { file: string; name: string; error: string };

/** A handoff file read for History; `cwd` names it as the plan's folder does. */
async function pastHandoff(file: string, cwd: string): Promise<PastHandoff> {
  const name = relative(cwd, file);
  try {
    const text = await readFile(file, "utf8");
    const { to, outline } = readHandoff(text);
    return { file, name, to, tokens: estimateTokens(text), outline };
  } catch (err) {
    return { file, name, error: err instanceof Error ? err.message : String(err) };
  }
}

export type AfterPhase = "next" | "you" | "nothing";

/** What the plan is called once every phase but `phase`, which just ended, is done; null while another one is left. */
function finished(view: PlanView, phase: number): string | null {
  // A plan that can't be read has no phases, which says nothing about it being done.
  if (!view.phases.some((p) => p.number === phase)) return null;
  return view.phases.every((p) => p.done || p.number === phase) ? (view.title ?? view.file) : null;
}

/**
 * The phase to run after `own`, which stands at `at`: the next one not done, else the first one left before it, as when
 * one is put first while a later one works. `own` is null once it is out of the plan, and then its place counts.
 */
function nextLeft<P extends { number: number; done: boolean }>(
  phases: readonly P[],
  own: { number: number } | null,
  at: number,
): P | undefined {
  const left = phases.filter((p) => !p.done && p.number !== own?.number);
  return left.find((p) => p.number >= at) ?? left[0];
}

function startedPhaseNext(
  from: string,
  started: { id: string; message: string },
  plan: string | null,
  phase: number | undefined,
): Extract<PhaseNext, { step: "started" }> {
  return {
    from,
    step: "started",
    ...started,
    ...(plan ? { plan } : {}),
    ...(phase !== undefined ? { phase } : {}),
  };
}

/** The plan files a run picks without asking, in the order it looks for them. */
const DEFAULT_PLANS = [join("docs", "plan.md"), "plan.md"];
/** Upper bound on a question passed to `handoff:ask` (16 KiB), rejecting oversized IPC prompts. */
export const MAX_ASK_QUESTION = 16_384;

/** Where the folder's other plans are, one Markdown file each. */
export const PLANS_FOLDER = join("docs", "plans");

/** A plan with a phase left to do, as home's Run as phases lists it: its file, what it is called, and what is next. */
export type OpenPlan = {
  /** The plan file's full path, which `plan:run` takes back. */
  file: string;
  /** The plan's title, else its file as the folder names it. */
  name: string;
  /** How many phases it has. */
  phases: number;
  /** The first phase not done. */
  next: { number: number; name: string };
  /** Set when an earlier finished phase in a saved run of this plan has no handoff yet (PL4). */
  missingHandoff?: { phase: number; name: string | null };
  /** Recorded phase-commit preference when a run of this plan has already chosen one (PL9). */
  commitEachPhase?: boolean;
};

/** Null for a file or folder that isn't there, or whose parent is a file; any other failure is thrown on. */
function goneIsNull(err: NodeJS.ErrnoException): null {
  if (err.code === "ENOENT" || err.code === "ENOTDIR") return null;
  throw err;
}

/** Every file in `cwd` that may be a plan: the default ones, then those in `docs/plans`, the last changed first. */
async function planFiles(cwd: string): Promise<string[]> {
  const folder = join(cwd, PLANS_FOLDER);
  const names = (await readdir(folder).catch(goneIsNull)) ?? [];
  const own = await Promise.all(
    names
      .filter((name) => name.endsWith(".md"))
      .map(async (name) => {
        const file = join(folder, name);
        // A link to nothing, a file deleted since the listing, or a folder named like one.
        const found = await stat(file).catch(goneIsNull);
        return found?.isFile() ? [{ file, at: found.mtimeMs }] : [];
      }),
  );
  return [
    ...DEFAULT_PLANS.map((name) => join(cwd, name)),
    ...own
      .flat()
      .sort((a, b) => b.at - a.at)
      .map((p) => p.file),
  ];
}

/** Latest finished phase of `run` before `nextNumber` if it has no handoff saved yet; undefined if a later phase already ran or it has a handoff. */
function missingHandoffFor(run: PlanRun | undefined, phases: readonly PlanPhase[], nextNumber: number) {
  if (!run) return undefined;
  const located = run.phases
    .map((p) => {
      const hit = locatePhase({ phase: p.phase, name: p.name ?? null }, null, phases);
      if (!hit) return null;
      return { phase: hit.number, name: hit.name, done: hit.done || p.ended === true, handoff: p.handoff };
    })
    .filter((c): c is { phase: number; name: string; done: boolean; handoff: string | undefined } => c !== null);
  if (located.some((c) => c.phase >= nextNumber)) return undefined;
  const latest = located.sort((a, b) => b.phase - a.phase)[0];
  if (!latest?.done || latest.handoff !== undefined) return undefined;
  return { phase: latest.phase, name: latest.name };
}

/** `file` as an open plan; null when it isn't there, isn't a plan, or every phase of it is done. */
async function openPlan(file: string, cwd: string, run?: PlanRun): Promise<OpenPlan | null> {
  const text = await readFile(file, "utf8").catch(goneIsNull);
  if (text === null) return null;
  let plan: Plan;
  try {
    plan = readPlan(text);
  } catch {
    // Not a plan: the folder may hold other notes. One the user picks by hand still says why it can't run.
    return null;
  }
  const next = plan.phases.find((p) => !p.done);
  if (!next) return null;
  const missingHandoff = missingHandoffFor(run, plan.phases, next.number);
  return {
    file,
    name: plan.title ?? relative(cwd, file),
    phases: plan.phases.length,
    next: { number: next.number, name: next.name },
    ...(missingHandoff ? { missingHandoff } : {}),
    ...(run?.commitEachPhase === undefined ? {} : { commitEachPhase: run.commitEachPhase }),
  };
}

/** The plan file to run in `cwd` without asking: `docs/plan.md`, else `plan.md`; null when neither is there. */
async function defaultPlanFile(cwd: string): Promise<string | null> {
  for (const name of DEFAULT_PLANS) {
    const file = join(cwd, name);
    if (
      await access(file).then(
        () => true,
        () => false,
      )
    )
      return file;
  }
  return null;
}

/** A phase as `plans.json` holds it; null without a number or a Claude Code session. */
function ranPhase(p: unknown): RanPhase | null {
  if (!isObject(p) || !Number.isInteger(p.phase) || typeof p.session !== "string" || !SESSION_ID.test(p.session))
    return null;
  const name = typeof p.name === "string" && p.name.length > 0 ? { name: p.name } : {};
  const handoff = typeof p.handoff === "string" ? { handoff: p.handoff } : {};
  const midPhase = p.midPhase === true ? { midPhase: true as const } : {};
  const tokens = typeof p.tokens === "number" ? { tokens: p.tokens } : {};
  const ended = p.ended === true ? { ended: true as const } : {};
  const order = typeof p.order === "number" ? { order: p.order } : {};
  return {
    phase: p.phase as number,
    ...name,
    session: p.session,
    ...handoff,
    ...midPhase,
    ...tokens,
    ...ended,
    ...order,
  };
}

type PhaseRef = { phase: number; name?: string | null | undefined };

const nonEmpty = (name: string | null | undefined): string | null => (name && name.length > 0 ? name : null);

/** Whether two phase references name the same phase: different names never collide when a removed phase kept its number. */
function samePhase(a: PhaseRef, b: PhaseRef): boolean {
  if (a.name && b.name && a.name !== b.name) return false;
  return a.phase === b.phase;
}

/** Finds a phase renamed in place when its exact name disappeared: the sole unclaimed new heading between surviving neighbours. */
function renamedPhase(oldNumber: number, before: readonly PlanPhase[], after: readonly PlanPhase[]): PlanPhase | null {
  const beforeNames = new Set(before.map((p) => p.name));
  const matched = new Map<number, number>();
  const claimed = new Set<number>();
  for (const b of before) {
    const hits = after.filter((p) => p.name === b.name);
    const occ = before.filter((p) => p.name === b.name && p.number < b.number).length;
    const hit = hits.length === 1 ? hits[0] : hits[occ];
    if (hit) {
      matched.set(b.number, hit.number);
      claimed.add(hit.number);
    }
  }
  const prevBefore = Math.max(0, ...[...matched.keys()].filter((n) => n < oldNumber));
  const afterKeys = [...matched.keys()].filter((n) => n > oldNumber);
  const nextBefore = afterKeys.length > 0 ? Math.min(...afterKeys) : before.length + 1;
  // Ambiguous if another phase between the same surviving neighbours also disappeared.
  const unmatchedBefore = before.filter(
    (p) => p.number > prevBefore && p.number < nextBefore && !matched.has(p.number),
  );
  if (unmatchedBefore.length !== 1) return null;
  const prevAfter = Math.max(0, ...[...matched].filter(([n]) => n < oldNumber).map(([, m]) => m));
  const afterBounds = [...matched].filter(([n]) => n > oldNumber).map(([, m]) => m);
  const nextAfter = afterBounds.length > 0 ? Math.min(...afterBounds) : after.length + 1;
  const candidates = after.filter(
    (p) => p.number > prevAfter && p.number < nextAfter && !claimed.has(p.number) && !beforeNames.has(p.name),
  );
  return candidates.length === 1 ? (candidates[0] ?? null) : null;
}

/** Where a phase identified by its number and last known name stands in `after`; null if it is no longer in `after`. */
function locatePhase(
  target: { phase: number; name: string | null },
  before: readonly PlanPhase[] | null,
  after: readonly PlanPhase[],
): PlanPhase | null {
  const name = nonEmpty(target.name) ?? nonEmpty(before?.find((p) => p.number === target.phase)?.name);
  if (name === null) return after.find((p) => p.number === target.phase) ?? null;
  const same = after.filter((p) => p.name === name);
  if (same.length === 1) return same[0] ?? null;
  if (same.length > 1) {
    const index = before ? before.filter((p) => p.name === name && p.number < target.phase).length : -1;
    if (index >= 0 && same[index]) return same[index];
    return same.reduce((best, p) =>
      Math.abs(p.number - target.phase) < Math.abs(best.number - target.phase) ? p : best,
    );
  }
  // Only treat as renamed in place if this exact phase existed in `before` (not one removed in an earlier edit).
  if (!before || before.find((p) => p.number === target.phase)?.name !== name) return null;
  return renamedPhase(target.phase, before, after);
}

/** Updates saved phase numbers and names in place against `after`; true if any entry changed. */
function remapSaved(phases: RanPhase[], prev: readonly PlanPhase[] | null, after: readonly PlanPhase[]): boolean {
  let changed = false;
  for (const saved of phases) {
    const hit = locatePhase({ phase: saved.phase, name: nonEmpty(saved.name) }, prev, after);
    if (!hit) continue;
    const hitName = nonEmpty(hit.name);
    if (saved.phase === hit.number && (!hitName || saved.name === hitName)) continue;
    saved.phase = hit.number;
    if (hitName) saved.name = hitName;
    changed = true;
  }
  return changed;
}

async function readRuns(file: string): Promise<PlanRun[]> {
  const data = await readJsonFile(file);
  if (data === undefined) return [];
  if (!Array.isArray(data)) throw new Error(`${file} is not a list of plan runs`);
  return data.map((run: unknown) => {
    if (!isObject(run) || typeof run.file !== "string" || typeof run.cwd !== "string" || !Array.isArray(run.phases))
      throw new Error(`${file}: a plan run has no plan file, folder or phases`);
    const phases = run.phases.map((p: unknown) => {
      const ran = ranPhase(p);
      if (!ran) throw new Error(`${file}: a phase of ${run.file} has no number or session`);
      return ran;
    });
    if (run.commitEachPhase !== undefined && typeof run.commitEachPhase !== "boolean")
      throw new Error(`${file}: commitEachPhase of ${run.file} is not a boolean`);
    return {
      file: run.file,
      cwd: run.cwd,
      phases,
      ...(run.commitEachPhase === undefined ? {} : { commitEachPhase: run.commitEachPhase }),
    };
  });
}

/** What a session is called: the name you gave it, its work item's, its task's or its folder's. */
const sessionName = (info: SessionInfo) => info.title ?? info.item?.title ?? info.task ?? basename(info.cwd);

/** The first message's line that names a session's phase and asks for its checkboxes, commit policy, and phase_done. */
function phaseMessage(phase: PlanPhase, file: string, commitEachPhase?: boolean): string {
  // Else Claude takes the phase whose heading has the number.
  const headed = phase.headed === undefined ? "" : ` (its heading there says ${phase.headed})`;
  const commit =
    commitEachPhase === true
      ? ", commit this phase's own changes locally"
      : commitEachPhase === false
        ? ", leave your changes uncommitted"
        : "";
  return `Do phase ${phase.number} of ${file}${headed}: ${phase.name}. Tick its checkboxes in the file as you finish them${commit}, then call phase_done.`;
}

/**
 * The phase a session is to run after a handoff: its plan file, the run's folder, its number, name and first message,
 * and whether it is the phase the handoff was written in the middle of.
 */
type NextPhase = { file: string; cwd: string; phase: number; name: string; message: string; midPhase: boolean };

/**
 * A plan file as last read, whether its last edit left it with fewer phases, as a half-written file has, and how to stop
 * watching it; null when it can't be watched.
 */
type Followed = {
  plan: Plan | null;
  text: string | null;
  shrank: boolean;
  error: string | null;
  stop: (() => void) | null;
  reading: Promise<void>;
};

/**
 * A window session's run and the phase it runs; its Claude Code session id comes with its first turn, and `replaced`
 * is the record of that phase it took over (a mid-phase handoff's writer), put back if it is stopped. `joined`: the
 * phase was run in a session that was already open, and `waits` is its message until that goes to Claude,
 * or null once it was deleted from the queue, when the next message to go counts as it. `order` counts up: of two
 * sessions on one phase, the later has it. `left`: the user left the plan as it is once the phase ended.
 */
type Running = {
  left?: true;
  run: PlanRun;
  phase: number;
  name: string | null;
  order: number;
  claude?: string;
  replaced?: RanPhase;
  joined?: { sent: boolean; waits: string | null };
  /** Set on relaunch when this phase finished while MoonVane was closed without writing a handoff (PL4). */
  paused?: PausedPlan;
  /** Working-tree baseline captured when this phase started from a handoff, for Stop/Edit keep-or-revert (PL15). */
  baseline?: PhaseBaseline;
};

/**
 * Lifecycle of one `(plan file, phase)` in this launch:
 * - `name`: heading name of the phase, so a removed phase's state never attaches to a different phase at the same number
 * - `ended`: phase ended via `phase_done` or plan file tick, so mid-phase handoff no longer applies
 * - `ticked`: phase was observed ticked in the plan file (or `phase_done` while already ticked), so no further checks run
 * - `advanced`: post-phase action (`phaseEnd`: ask/auto) has already run for this phase
 */
type PhaseState = {
  file: string;
  phase: number;
  name: string | null;
  ended: boolean;
  ticked: boolean;
  advanced: boolean;
};

type StartingPhase = { file: string; phase: number; name: string | null };

/** Safety ceiling before a waiting phase fails if a running turn never sends `idle` (5 minutes). */
const DEFAULT_TURN_WAIT_MS = 5 * 60_000;

type WaitingTurn = {
  running: Running;
  state: PhaseState;
  timer: ReturnType<typeof setTimeout>;
  holding?: "queued";
  noted?: boolean;
};

type PlansSessions = Pick<Sessions, "list" | "claudeSession" | "start" | "archive" | "send"> & {
  stop?(id: string): Promise<void>;
  pickedIn?: Sessions["pickedIn"];
};

export type PlansDeps = {
  /** Path to `plans.json` in the profile folder. */
  file: string;
  /** The live sessions manager; null during launch before sessions start. */
  sessions(): PlansSessions | null;
  /** Asks a read-only fork of a session in its own process; `parse` checks its one answer. */
  ask<T>(request: ReadOnlyRequest, parse: (value: unknown) => T): Promise<T>;
  /** Asks the user to pick a plan file in `folder` when no default exists; null when cancelled. */
  pickPlan(folder: string): Promise<string | null>;
  /** Checks that `cwd` is a folder main handed out (`KnownFolders`). */
  folder(cwd: string): string;
  /** The user's own pull requests in Azure DevOps; null while signed out. */
  yourPulls(): readonly Pull[] | null;
  /** Settings › Sessions' At the end of a phase. */
  phaseEnd(): PhaseEnd;
  /** Pushes a session's updated plan view to the page (`plan:changed`). */
  onPlanChanged(id: string, view: PlanView): void;
  /** Called when session `id` starts on a phase of a plan whose phases `before` it are open. */
  onPhaseLinked(id: string, before: string[]): void;
  /** Called when session `id` links to a plan run that already has plan-scoped folder trust (PL7). */
  onPlanTrusted?(id: string): void;
  /** Called whenever plans waiting for you in Needs you change (PL8). `quiet`: true for relaunch recovery. */
  onNeedsChanged?(needs: readonly PlanNeed[], quiet?: boolean): void;
  /** Pushes a phase's checks to the page (`phase:done`); null once the session runs another phase. */
  onPhaseDone(id: string, done: PhaseDone | null): void;
  /** Pushes what follows a phase's end to the page (`phase:next`). */
  onPhaseNext(next: PhaseNext): void;
  /** Called when saving `plans.json` or watching a plan folder fails. */
  onRunError(err: unknown): void;
  log: Log;
  /** Claude Code's projects directory; defaults to `PROJECTS_ROOT`. */
  claudeProjects?: string;
  /** Checks a session's repository and transcript; defaults to `handoffChecks`. */
  check?: (cwd: string, transcript: string, yours: readonly Pull[] | null) => Promise<HandoffChecks>;
  /** How long to wait for a running turn to end after a phase finishes before failing the wait. */
  turnWaitMs?: number;
};

function parseRunArg(arg: unknown) {
  const { cwd, mode, model, file, session, commitEachPhase, worktree, provider } = isObject(arg) ? arg : {};
  if (commitEachPhase !== undefined && typeof commitEachPhase !== "boolean")
    throw new Error("A plan run's commitEachPhase must be a boolean");
  if (worktree !== undefined && typeof worktree !== "boolean")
    throw new Error("A plan run's worktree must be a boolean");
  if (worktree && session !== undefined)
    throw new Error("A plan run in an open session can't start in a new worktree.");
  if (provider !== undefined && !isProviderId(provider))
    throw new Error("A plan run's provider must be claude or antigravity");
  return { cwd, mode, model, file, session, commitEachPhase, worktree, provider };
}

/**
 * Owns plan runs (`plans.json`), plan file watchers, phase-end checks and progression, handoffs, and History's past
 * plan list with cached transcript tokens.
 */
export class Plans {
  readonly #deps: PlansDeps;
  readonly #projects: string;
  readonly #check: (cwd: string, transcript: string, yours: readonly Pull[] | null) => Promise<HandoffChecks>;
  readonly #turnWaitMs: number;
  #runs: PlanRun[] = [];
  readonly #running = new Map<string, Running>();
  /** The last `sync`: what sessions run is known once it is done. */
  #syncing: Promise<void> = Promise.resolve();
  #order = 0;
  readonly #followed = new Map<string, Followed>();
  /** Per-phase lifecycle states in this launch, matched by file and phase identity. */
  readonly #phases: PhaseState[] = [];
  /** Phases whose new session is still starting, so no session is on them yet. */
  readonly #starting = new Set<StartingPhase>();
  /** Window sessions currently inside a Claude turn (between `turn` and `idle`). */
  readonly #busy = new Set<string>();
  /** Queued user message counts per window session reported by the session host. */
  readonly #queued = new Map<string, number>();
  /** Window sessions whose active turn was stopped by the user; its `idle` shows checks without auto-advancing. */
  readonly #interrupted = new Set<string>();
  /** Ended phases waiting for their session's current turn to finish before running checks and writing a handoff. */
  readonly #waitingTurn = new Map<string, WaitingTurn>();
  /** The sessions that were in a turn that ran on through a restart of MoonVane, until their run is found. */
  readonly #wentOn = new Set<string>();
  /** Sessions whose phase ended and whose next one MoonVane is starting. */
  readonly #advancing = new Set<string>();
  /** Sessions a handoff started that came back after a launch without a conversation, so the plan doesn't know them. */
  readonly #unbegun = new Set<string>();
  #launchedAt = 0;
  /** Paused plan sessions currently running `continuePaused`, preventing duplicate handoffs on double-click. */
  readonly #continuing = new Set<string>();
  /**
   * Folders trusted for the life of a plan run without ticking Remember (PL7); never persisted to global settings.
   * `places` are those whose Forget ends it, as they were then: a worktree can be gone since.
   */
  readonly #planTrust = new Map<PlanRun, Map<string, { fingerprint: string; places: readonly string[] }>>();
  /** Plan run currently spawning a session synchronously inside `#runInNew`, for spawn-time plan trust lookup (PL7). */
  #spawningRun: PlanRun | null = null;
  /** Plan-level Needs you items (PL8): Ask handoff waiting, plan stopped mid-phase, or done with failed final tests. */
  readonly #needs = new Map<string, PlanNeed>();
  #lookingAt: string | null = null;
  /** Checks of the phase each session last ended, for `phase:get`. */
  readonly #done = new Map<string, PhaseDone>();
  /** Per-session check generation, so an earlier slow check never overwrites a newer one. */
  readonly #checkGen = new Map<string, number>();
  /** Handoff files main wrote since launch, with the folder, session id, provider, and original outline. */
  readonly #files = new Map<
    string,
    {
      cwd: string;
      from: string;
      item: SessionItem | null;
      folders: string[];
      original: HandoffOutline;
      provider?: ProviderId;
    }
  >();
  /** Cached transcript tokens per past Claude Code session, invalidated when the transcript's mtime changes. */
  readonly #tokensCache = new Map<string, { file: string; mtimeMs: number; tokens: number | null }>();
  #saving = Promise.resolve();

  constructor(deps: PlansDeps) {
    this.#deps = deps;
    this.#projects = deps.claudeProjects ?? PROJECTS_ROOT;
    this.#check = deps.check ?? handoffChecks;
    this.#turnWaitMs = deps.turnWaitMs ?? DEFAULT_TURN_WAIT_MS;
  }

  /** Reads the saved runs; call before sessions come back so `sync` finds the phase each one runs. */
  async load(): Promise<void> {
    this.#launchedAt = Date.now();
    this.#runs = await readRuns(this.#deps.file);
  }

  /**
   * Run as phases (`plan:run`): starts a new session in the folder on the plan's first phase not done (`docs/plan.md`,
   * else `plan.md`, else the file `pickPlan` asks the user for). Resolves with the session and first message, or null
   * when the user cancels picking a file. `item`: the work item the session is for; `folders`: those it works in too. With `file` it runs that plan, one
   * `open` lists, and with `file` null the one the user picks. With `session` it starts none: that open session runs
   * the phase in its own folder, on the model and in the mode it has, and the caller sends it the message.
   */
  async run(
    arg: unknown,
    item: SessionItem | null = null,
    folders: string[] = [],
    makeWorktree?: (folder: string, words: string) => Promise<string>,
  ): Promise<{ id: string; message: string } | null> {
    const { cwd, mode, model, file: asked, session, commitEachPhase, worktree, provider } = parseRunArg(arg);
    const joined = session === undefined ? null : this.#joinable(session);
    const folder = joined ? joined.cwd : this.#folder(cwd);
    const listed = asked === undefined ? await defaultPlanFile(folder) : asked;
    // The page names the file, so it can only be one of the folder's plans: never any other path on disk.
    if (listed !== null && !(await planFiles(folder)).includes(String(listed)))
      throw new Error("MoonVane runs only a plan it listed or one you pick.");
    const file = listed === null ? await this.#deps.pickPlan(folder) : String(listed);
    if (!file) return null;
    const existing = this.#runs.find((r) => r.file === file)?.commitEachPhase;
    const recordCommit = commitEachPhase ?? (listed === null && existing === undefined ? true : undefined);
    const initial = await this.#nextPhase(file, folder, recordCommit ?? existing);
    if (joined) {
      await this.#join(joined.id, file, folder, initial.phase, initial.name, initial.message, recordCommit);
      return { id: joined.id, message: initial.message };
    }
    const target = worktree ? await this.#intoWorktree(folder, file, initial.name, makeWorktree) : { folder, file };
    const next = target.folder === folder ? initial : await this.#nextPhase(target.file, target.folder, recordCommit);
    const start = () =>
      provider !== undefined
        ? this.#sessions().start(
            target.folder,
            modeOf(mode),
            null,
            null,
            modelOf(model),
            null,
            item,
            null,
            folders,
            provider,
          )
        : this.#sessions().start(target.folder, modeOf(mode), null, null, modelOf(model), null, item, null, folders);
    return {
      id: await this.#runInNew(start, target.file, target.folder, next.phase, next.name, recordCommit),
      message: next.message,
    };
  }

  /** Makes a new worktree for a plan run and copies an untracked/gitignored plan file into it so phases stay self-contained. */
  async #intoWorktree(
    folder: string,
    file: string,
    phaseName: string,
    makeWorktree?: (folder: string, words: string) => Promise<string>,
  ): Promise<{ folder: string; file: string }> {
    if (!makeWorktree) throw new Error("This folder can't start a plan in a new worktree.");
    const stem = basename(file, ".md");
    const words = stem && stem !== "plan" ? stem : phaseName || "plan";
    const targetFolder = await makeWorktree(folder, words);
    const rel = relative(folder, file);
    if (!rel || rel.startsWith("..") || isAbsolute(rel)) return { folder: targetFolder, file };
    const targetFile = join(targetFolder, rel);
    if (!existsSync(targetFile)) {
      mkdirSync(dirname(targetFile), { recursive: true });
      copyFileSync(file, targetFile);
    }
    return { folder: targetFolder, file: targetFile };
  }

  /** The folder's plans with a phase left to do (`plan:open`), its default ones first, then the last changed. */
  async open(cwd: unknown): Promise<OpenPlan[]> {
    if (typeof cwd !== "string") throw new Error("A plan's folder must be a string");
    const folder = this.#deps.folder(cwd);
    const plans = await Promise.all(
      (await planFiles(folder)).map((file) =>
        openPlan(
          file,
          folder,
          this.#runs.find((r) => r.file === file),
        ),
      ),
    );
    return plans.filter((plan) => plan !== null);
  }

  /**
   * Continues a plan paused on relaunch (`plan:continue`, PL4): writes the handoff from session `id`, unless it has
   * one, and starts the next undone phase in one press, refusing if the session is mid-turn or another session already runs that phase.
   */
  async continuePaused(id: unknown): Promise<{ id: string; message: string }> {
    if (typeof id !== "string") throw new Error("A session id must be a string");
    const running = this.#running.get(id);
    const paused = running?.paused;
    if (!running || !paused) throw new Error("This plan isn't paused.");
    if (this.#continuing.has(id)) throw new Error("Already continuing this plan.");
    const sessions = this.#sessions();
    const claude = sessions.claudeSession(id);
    if (this.#busy.has(id) || (claude && this.#isConversationBusy(sessions, claude))) {
      throw new Error("Wait for the previous session's turn to finish, or stop it, before starting the next session.");
    }
    const target: NextPhase = {
      file: running.run.file,
      cwd: running.run.cwd,
      phase: paused.nextPhase,
      name: paused.nextName,
      message: "",
      midPhase: false,
    };
    const alreadyTaken = this.#hasNext(id, target);
    if (alreadyTaken !== null) {
      throw new Error(`Phase ${paused.nextPhase} already runs in the session "${alreadyTaken}".`);
    }
    this.#continuing.add(id);
    let wroteHandoff = false;
    try {
      const written = await this.#handoffOf(id, paused);
      // Failing from here leaves one that had its handoff paused, to try again: only this band starts from it.
      wroteHandoff = paused.handoff === undefined;
      if (this.#running.get(id) !== running) {
        throw new Error("This session moved on to another phase while the handoff was written. The handoff is kept.");
      }
      const source = this.#files.get(written.file);
      const next = source ? await this.#nextAfter(written.file, source.from) : null;
      if (!next) {
        throw new Error("No remaining phase is left to start. The handoff is kept.");
      }
      const taken = this.#hasNext(id, next);
      if (taken !== null) {
        throw new Error(`Phase ${next.phase} already runs in the session "${taken}". The handoff is kept.`);
      }
      const started = await this.#goOn(written.file, running);
      // Not awaited: the new session waits for its message meanwhile, whatever becomes of the old one.
      void this.#archiveUnbegun(written.file).catch((err: unknown) =>
        this.#deps.log.error("archiving a phase's session that never began", err),
      );
      return started;
    } finally {
      this.#continuing.delete(id);
      if (wroteHandoff && running.paused) {
        delete running.paused;
        this.#push(running.run.file);
      }
    }
  }

  /** What the phase after the `paused` one of session `id` starts from: the handoff it saved before this launch, or a new one. */
  async #handoffOf(id: string, { handoff: file }: PausedPlan): Promise<WrittenHandoff> {
    // It isn't in git, so a clean can have taken it.
    if (file === undefined || !existsSync(file)) return this.writeHandoff(id);
    const info = this.#sessions()
      .list()
      .find((s) => s.id === id);
    const from = this.#sessions().claudeSession(id);
    if (!info || !from) throw new Error(`No session ${id}`);
    const saved = await this.readHandoff(file);
    this.#files.set(file, {
      ...{ cwd: info.cwd, from, item: info.item ?? null },
      ...{ folders: info.folders ?? [], original: saved.outline },
      ...(info.provider !== undefined && { provider: info.provider }),
    });
    return saved;
  }

  /** Archives the sessions from before this launch that handoff `file` started and nobody has used. */
  async #archiveUnbegun(file: string): Promise<void> {
    const sessions = this.#sessions();
    for (const { id, handoff } of sessions.list()) {
      if (handoff?.file === file && this.#unbegun.has(id) && !this.#busy.has(id)) await sessions.archive(id);
    }
  }

  /** Dismisses the paused-on-relaunch prompt or Ask handoff need for session `id` (`plan:leave-paused`, PL4/PL8). */
  leavePaused(id: unknown): void {
    if (typeof id !== "string") throw new Error("A session id must be a string");
    const running = this.#running.get(id);
    if (running) running.left = true;
    if (!running?.paused) {
      if (running) this.#push(running.run.file);
      if (this.#needs.get(id)?.state === "handoff") this.#clearNeed(id);
      return;
    }
    delete running.paused;
    this.#clearNeed(id);
    this.#push(running.run.file);
  }

  /** The plan's name for session `id`, so Needs you names plan asks after the plan (PL8); null outside a plan. */
  planTitleFor(id: string): string | null {
    const running = this.#running.get(id);
    if (!running) return null;
    const plan = this.#followed.get(running.run.file)?.plan;
    return plan?.title ?? relative(running.run.cwd, running.run.file);
  }

  /** Plans currently waiting for you in Needs you (PL8). */
  needs(): PlanNeed[] {
    return [...this.#needs.values()];
  }

  /** Tracks which session the user is viewing and clears done-with-failed-tests entries when opened (PL8). */
  lookingAt(id: string | null): void {
    this.#lookingAt = id;
    if (id !== null && this.#needs.get(id)?.state === "tests-failed") this.#clearNeed(id);
  }

  /**
   * Records a folder trusted for this plan run without ticking Remember (PL7); returns the open window session ids in
   * the same plan run so main can push the updated plan trust to each of them. `places` is `Sessions.trustPlaces`.
   */
  trustFolder(id: string, cwd: string, fingerprint: string, places: readonly string[]): string[] {
    const running = this.#running.get(id);
    if (!running) return [];
    let trusted = this.#planTrust.get(running.run);
    if (!trusted) {
      trusted = new Map();
      this.#planTrust.set(running.run, trusted);
    }
    trusted.set(cwd, { fingerprint, places });
    return [...this.#running].filter(([, r]) => r.run === running.run).map(([sessionId]) => sessionId);
  }

  /** Folders trusted for session `id`'s current plan run (PL7); empty outside a plan or before trust is granted. */
  trustedFoldersFor(id: string): Record<string, string> {
    return this.#trustedIn(this.#running.get(id)?.run);
  }

  #trustedIn(run: PlanRun | null | undefined): Record<string, string> {
    const trusted = run ? this.#planTrust.get(run) : undefined;
    return Object.fromEntries([...(trusted ?? [])].map(([cwd, { fingerprint }]) => [cwd, fingerprint]));
  }

  /** Plans no longer go by the trust you gave in them where `key` says, which you forgot: a key of `trustedFolders`. */
  forgetTrust(key: string): void {
    const place = onDisk(repositoryOfTrust(key));
    for (const trusted of this.#planTrust.values())
      for (const [cwd, { places }] of trusted) if (places.includes(place)) trusted.delete(cwd);
  }

  /**
   * Folders trusted for a session being spawned (PL7): covers restarts (`id`), handoff phases (`handoffFile`), and
   * synchronous starts via `run` (`#spawningRun`), so Phase 2 starts trusted before `askFolderTrust` runs.
   */
  trustedFoldersForSpawn(id: string, handoffFile?: string): Record<string, string> {
    const running = this.#running.get(id);
    const run =
      running?.run ??
      (handoffFile && this.#files.has(handoffFile) ? this.#wrote(handoffFile)?.run : undefined) ??
      this.#spawningRun;
    return this.#trustedIn(run);
  }

  /** Drops plan-scoped trust once a plan run has no open or starting sessions left. */
  #prunePlanTrust(): void {
    for (const run of [...this.#planTrust.keys()]) {
      const open = [...this.#running.values()].some((r) => r.run === run);
      const starting = [...this.#starting].some((s) => s.file === run.file);
      if (!open && !starting) this.#planTrust.delete(run);
    }
  }

  /** Whether a run of the plan `file` is kept, also once the file is gone. */
  hasRun(file: string): boolean {
    return this.#runs.some((run) => run.file === file);
  }

  /** What window session `id`'s plan strip shows (`plan:get`); null when it runs no phase of a plan. */
  view(id: unknown): PlanView | null {
    if (typeof id !== "string") throw new Error("MoonVane got a plan request it can't read.");
    return this.#view(id);
  }

  /** The checks of the phase session `id` last ended (`phase:get`); null when none ended yet. */
  phaseChecks(id: unknown): PhaseDone | null {
    if (typeof id !== "string") throw new Error("MoonVane got a phase request it can't read.");
    return this.#done.get(id) ?? null;
  }

  /**
   * Stop on a phase started on its own (HO4b, PL15): if `action` is omitted and the phase modified files since it
   * started, stops its process and returns the modified files so the user can choose Keep vs Revert. Otherwise archives
   * session `id` (reverting only this phase's edits when `action === "revert"`) and rolls the run back.
   */
  async stop(id: unknown, action?: unknown): Promise<StopPhaseResult> {
    if (typeof id !== "string") throw new Error("A session id must be a string");
    if (action !== undefined && action !== "keep" && action !== "revert")
      throw new Error("MoonVane got a stop action it can't read.");
    const running = this.#running.get(id);
    if (running?.joined)
      throw new Error("The session had work in it before this phase. Archive it if you want to end all of it.");
    const baseline = running?.baseline;
    if (action === undefined && baseline) {
      await this.#sessions().stop?.(id);
      const changed = await modifiedSinceBaseline(baseline);
      if (changed.length > 0) {
        const fromPhase =
          this.#sessions()
            .list()
            .find((s) => s.id === id)?.handoff?.phase ?? null;
        return { archived: false, phase: running.phase, fromPhase, files: changed.map((c) => c.path) };
      }
    }
    let files: string[] = [];
    if (action === "revert" && baseline) {
      await this.#sessions().stop?.(id);
      files = await revertSinceBaseline(baseline);
    } else if (action === "keep" && baseline) {
      files = (await modifiedSinceBaseline(baseline)).map((c) => c.path);
    }
    await this.#archiveStopped(id, running);
    return { archived: true, files, reverted: action === "revert" };
  }

  async #archiveStopped(id: string, running: Running | undefined): Promise<void> {
    await this.#sessions().archive(id);
    if (!running) return;
    this.#running.delete(id);
    this.#busy.delete(id);
    this.#queued.delete(id);
    this.#interrupted.delete(id);
    this.#cancelWait(id);
    this.#done.delete(id);
    this.#checkGen.delete(id);
    this.#clearNeed(id);
    this.#prunePlanTrust();
    const { run, claude, replaced } = running;
    const own = run.phases.find((p) => samePhase(p, running) && p.session === claude);
    // Another session has taken the phase since: its record stays the only one.
    if (!own) return;
    run.phases = [...run.phases.filter((p) => p !== own), ...(replaced ? [replaced] : [])];
    await this.#save();
    this.#push(run.file);
  }

  /**
   * Called with the window's sessions after each change, each with its Claude Code session once it has one: saves the
   * session of each phase as it becomes known, finds the run of a session that came back after a restart, and stops
   * following files no session runs any more. Resolves once every write so far is done.
   */
  sync(sessions: { id: string; claude: string | null }[]): Promise<void> {
    this.#syncing = this.#sync(sessions);
    return this.#syncing;
  }

  async #sync(sessions: { id: string; claude: string | null }[]): Promise<void> {
    let learned = false;
    const pushed = new Set<string>();
    this.#noteUnbegun(sessions);
    for (const { id, claude } of sessions) {
      if (claude && (await this.#syncSession(id, claude, pushed))) learned = true;
    }
    const givenBack = this.#dropClosed(sessions);
    for (const file of givenBack) pushed.add(file);
    for (const [file, followed] of this.#followed) {
      if ([...this.#running.values()].some((r) => r.run.file === file)) continue;
      followed.stop?.();
      this.#followed.delete(file);
    }
    this.#prunePlanTrust();
    if (learned || givenBack.length > 0) void this.#save();
    await this.#saving;
    for (const file of pushed) this.#push(file);
  }

  #noteUnbegun(sessions: readonly { id: string; claude: string | null }[]): void {
    const infos = this.#deps.sessions()?.list() ?? [];
    for (const { id, claude } of sessions) {
      const handoff = infos.find((s) => s.id === id)?.handoff;
      if (claude === null && handoff && handoff.at <= this.#launchedAt && !this.#running.has(id)) this.#unbegun.add(id);
    }
  }

  /** You went on in session `id` yourself, which a crash cut off from the plan: it runs the phase it was started for. */
  async #takeUp(id: string): Promise<void> {
    const link = this.#deps
      .sessions()
      ?.list()
      .find((s) => s.id === id)?.handoff;
    const next = link && this.#wrote(link.file) ? await this.#nextAfter(link.file, link.from) : null;
    if (!next || this.#running.has(id) || this.#takenBy(id, next.file, next) !== null) return;
    await this.#link(id, next.file, next.cwd, next.phase, next.name);
  }

  async #syncSession(id: string, claude: string, pushed: Set<string>): Promise<boolean> {
    if (this.#unbegun.delete(id)) await this.#takeUp(id);
    const running = this.#running.get(id);
    if (!running) return this.#find(id, claude);
    if (!this.#learn(running, claude)) return false;
    pushed.add(running.run.file);
    return true;
  }

  /** Forgets the sessions that aren't among the open ones; gives the plan files in which one gave a phase back. */
  #dropClosed(open: readonly { id: string }[]): string[] {
    const openIds = new Set(open.map((s) => s.id));
    for (const about of [this.#busy, this.#queued, this.#interrupted, this.#unbegun]) {
      for (const id of [...about.keys()]) if (!openIds.has(id)) about.delete(id);
    }
    let droppedNeed = false;
    for (const id of [...this.#needs.keys()]) {
      if (!openIds.has(id)) droppedNeed = this.#needs.delete(id) || droppedNeed;
    }
    const closed = [...this.#running].filter(([id]) => !openIds.has(id));
    for (const [id] of closed) {
      this.#running.delete(id);
      this.#cancelWait(id);
      this.#done.delete(id);
      this.#checkGen.delete(id);
    }
    if (droppedNeed) this.#deps.onNeedsChanged?.(this.needs());
    // Once all of them are gone, so none gets a phase back that closed too.
    return closed.flatMap(([, running]) => (this.#giveBack(running) ? [running.run.file] : []));
  }

  /** A host started again (a restart) hears again that its session runs a plan, so it pauses automatic compacts. */
  onHostReady(id: string): void {
    this.#busy.delete(id);
    this.#queued.delete(id);
    this.#interrupted.delete(id);
    this.#cancelWait(id);
    const stays = this.#running.get(id)?.paused !== undefined || this.#cutOff(id);
    if (!stays && this.#needs.get(id)?.state === "stopped") this.#clearNeed(id);
    if (this.#view(id)) this.#deps.sessions()?.send(id, { type: "plan" });
  }

  /**
   * Session `id` started a Claude turn: an ended phase waits for this turn to finish before checking and handing off. With
   * `repeats` it did before MoonVane restarted, and a phase that ended in it still goes on as it would have.
   */
  turnStarted(id: string, repeats = false): void {
    if (repeats) this.#wentOn.add(id);
    this.#interrupted.delete(id);
    this.#busy.add(id);
    this.#clearNeed(id);
  }

  /** Updates how many user messages are queued behind the current turn for session `id`. */
  queued(id: string, count: number): void {
    if (count > 0) {
      this.#queued.set(id, count);
      const waiting = this.#waitingTurn.get(id);
      if (waiting) this.#markHolding(id, waiting);
      return;
    }
    this.#queued.delete(id);
    if (this.#busy.has(id)) return;
    const waiting = this.#takeWait(id);
    if (!waiting) return;
    if (waiting.holding) this.#pushSession(id);
    if (this.#running.get(id) !== waiting.running || this.#lost(id, waiting.running)) return;
    this.#finishPhase(id, waiting.running, waiting.state);
  }

  /**
   * What comes after the phase that ended in the turn session `id` just ended, asked before `turnEnded` goes on with it:
   * the next one by itself, the next one once the user starts it, or nothing. Null when no phase ended in it.
   */
  afterPhase(id: string): AfterPhase | null {
    const waiting = this.#waitingTurn.get(id);
    const view = this.#view(id);
    if (!waiting || !view || this.#running.get(id) !== waiting.running || this.#lost(id, waiting.running)) return null;
    if (!hasPhaseLeft(view)) return "nothing";
    return this.#deps.phaseEnd() === "auto" && !waiting.state.advanced && !this.#interrupted.has(id) ? "next" : "you";
  }

  /** Session `id`'s turn ended: hold handoff while user messages are queued, else run deferred phase checks and handoff. */
  turnEnded(id: string): void {
    this.#busy.delete(id);
    const interrupted = this.#interrupted.delete(id);
    const waiting = this.#waitingTurn.get(id);
    if (!waiting) {
      // Refresh an existing Phase/Plan done card after a follow-up turn finishes (PL15).
      const running = this.#running.get(id);
      if (this.#done.has(id) && running && !this.#lost(id, running)) {
        void this.#checkPhase(id).catch((err: unknown) =>
          this.#deps.log.error(`rechecking phase ${running.phase} of session ${id}`, err),
        );
      }
      return;
    }
    if (!interrupted && (this.#queued.get(id) ?? 0) > 0) {
      // Reset the wait ceiling so answering the queued message has its own full turn budget.
      clearTimeout(waiting.timer);
      waiting.timer = setTimeout(() => this.#turnTimedOut(id), this.#turnWaitMs);
      waiting.timer.unref?.();
      this.#markHolding(id, waiting);
      return;
    }
    this.#takeWait(id);
    if (waiting.holding) this.#pushSession(id);
    if (this.#running.get(id) !== waiting.running || this.#lost(id, waiting.running)) return;
    if (interrupted) {
      this.#pushSession(id);
      void this.#checkPhase(id).catch((err: unknown) =>
        this.#deps.log.error(`checking phase ${waiting.running.phase} of session ${id}`, err),
      );
      return;
    }
    this.#finishPhase(id, waiting.running, waiting.state);
  }

  /** Session `id`'s turn ended in error: show checks and surface the failure in Needs you (PL8). */
  turnFailed(id: string, error: string): void {
    // Keep `#busy` until `idle` arrives: another queued or steered turn may still be running in the host.
    const waiting = this.#takeWait(id);
    if (waiting) {
      if (waiting.holding) this.#pushSession(id);
      this.#failWaitingTurn(id, waiting, `The turn failed before the handoff could be written: ${sentence(error)}`);
      return;
    }
    const running = this.#running.get(id);
    if (running && this.#isActivePhase(id, running)) {
      this.#setNeed(
        id,
        "stopped",
        `Claude stopped halfway: ${sentence(error)} Open the phase to continue or hand off.`,
      );
    }
  }

  /** The user stopped session `id`'s turn: wait for `idle`, then show the Phase done card without auto-advancing. */
  turnInterrupted(id: string): void {
    if (this.#busy.has(id)) this.#interrupted.add(id);
  }

  /** Session `id`'s host process exited: clear turn state, and surface unexpected stops in Needs you (PL8). */
  sessionExited(id: string, unexpected = false): void {
    this.#busy.delete(id);
    this.#queued.delete(id);
    this.#interrupted.delete(id);
    this.#wentOn.delete(id);
    const waiting = this.#takeWait(id);
    if (waiting?.holding) this.#pushSession(id);
    if (!unexpected) return;
    if (waiting) {
      this.#failWaitingTurn(id, waiting, "The session stopped before the turn ended.");
      return;
    }
    const running = this.#running.get(id);
    if (running && this.#isActivePhase(id, running)) {
      this.#setNeed(id, "stopped", "The session stopped unexpectedly. Open the phase to restart or hand off.");
    }
  }

  /** A message went to Claude in session `id`: the phase's own, once it no longer waits in the queue. */
  messageSent(id: string, text: string): void {
    const joined = this.#running.get(id)?.joined;
    if (joined && (joined.waits === null || joined.waits === text)) joined.sent = true;
  }

  /**
   * A message was deleted from session `id`'s queue (`plan:unqueued`). When it was the phase's own, the session still
   * runs the phase, and the user's next message, in their own words, starts Claude on it.
   */
  unqueued(id: unknown, text: unknown): void {
    if (typeof id !== "string" || typeof text !== "string")
      throw new Error("MoonVane got a queue change it can't read.");
    const joined = this.#running.get(id)?.joined;
    if (joined?.waits === text) joined.waits = null;
  }

  /**
   * Claude called `phase_done` in a session: refuses if the phase still has open checkboxes in the plan file (returning
   * them so Claude can finish and tick them), otherwise ends the phase.
   */
  async calledDone(id: string): Promise<PhaseDoneOutcome> {
    // One that went on while MoonVane restarted can have called it before its run was found.
    if (!this.#running.has(id)) await this.#syncing;
    const running = this.#running.get(id);
    if (!running) {
      this.#deps.log.warn(`session ${id} called phase_done but runs no plan`);
      return { ok: true, ended: false };
    }
    if (running.joined && !running.joined.sent) {
      // Claude hasn't had the phase's message, so what it finished is what it did before.
      this.#deps.log.info(`session ${id} called phase_done for work before phase ${running.phase}`);
      return { ok: true, ended: false };
    }
    if (this.#isStopped(id) || this.#lost(id, running)) {
      this.#deps.log.info(`session ${id} called phase_done for phase ${running.phase}, which is stopped or taken over`);
      return { ok: true, ended: false };
    }
    // Sync the followed plan through its serialized queue so `followed.plan` and phase identity are current before checking boxes.
    await this.#syncFile(running.run.file, true);
    // Session may have stopped, closed, or lost the phase while the plan file was read.
    if (this.#isStopped(id) || this.#running.get(id) !== running || this.#lost(id, running)) {
      return { ok: true, ended: false };
    }
    const state = this.#phaseState(running.run.file, running.phase, running.name);
    if (state.ticked) return { ok: true, ended: true };
    const plan = this.#followed.get(running.run.file)?.plan ?? null;
    const own = plan ? locatePhase(running, null, plan.phases) : null;
    if (own && !own.done && own.open.length > 0) {
      this.#deps.log.info(
        `session ${id} called phase_done for phase ${own.number} with ${own.open.length} open checkbox(es)`,
      );
      return {
        ok: false,
        phase: own.number,
        name: own.name,
        file: relative(running.run.cwd, running.run.file),
        open: own.open,
      };
    }
    if (own?.done) state.ticked = true;
    this.#endPhase(id, running, state);
    return { ok: true, ended: true };
  }

  /**
   * Every saved run, the last started first, as History lists it (`history:plans`), using mtime-cached transcript
   * tokens; a session whose transcript can't be read leaves its run listed, saying why.
   */
  async past(): Promise<PastPlan[]> {
    return Promise.all(
      this.#runs
        .filter((run) => run.phases.length > 0)
        .toReversed()
        .map(async (run) => {
          let plan: Plan | null = null;
          let error: string | null = null;
          try {
            plan = readPlan(await readFile(run.file, "utf8"));
          } catch (err) {
            error = err instanceof Error ? err.message : String(err);
          }
          const ran = await Promise.all(
            run.phases
              .toSorted((a, b) => a.phase - b.phase)
              .map(async ({ phase, name, session, handoff }) => ({
                number: phase,
                name: plan
                  ? (plan.phases.find((p) => samePhase({ phase, name }, { phase: p.number, name: p.name }))?.name ??
                    name ??
                    null)
                  : null,
                session,
                ...(await this.#phaseTokens(session).then(
                  (n) => ({ tokens: n, tokensError: null }),
                  (err: unknown) => ({ tokens: null, tokensError: err instanceof Error ? err.message : String(err) }),
                )),
                handoff: handoff === undefined ? null : await pastHandoff(handoff, run.cwd),
              })),
          );
          const phases = plan?.phases.length ?? Math.max(...ran.map((p) => p.number));
          return {
            file: relative(run.cwd, run.file),
            path: run.file,
            cwd: run.cwd,
            title: plan?.title ?? null,
            phases,
            ran,
            error,
          };
        }),
    );
  }

  /** Writes a handoff from one of the window's sessions (`handoff:write`): Claude's outline, MoonVane's checks, saved in the repo. */
  async writeHandoff(id: unknown): Promise<WrittenHandoff> {
    if (typeof id !== "string") throw new Error("MoonVane got a handoff request it can't read.");
    const running = this.#running.get(id);
    const heldNeed = this.#needs.get(id)?.state === "handoff" ? this.#needs.get(id) : undefined;
    if (heldNeed) this.#clearNeed(id);
    try {
      return await this.#writeHandoffFrom(id);
    } catch (err) {
      if (heldNeed && this.#running.get(id) === running && !this.#needs.has(id)) {
        this.#needs.set(id, heldNeed);
        this.#deps.onNeedsChanged?.(this.needs(), true);
      }
      this.#deps.log.error(`writing a handoff from session ${id}`, err);
      throw err;
    }
  }

  /** The handoff sheet's edits over a handoff main wrote (`handoff:save`). */
  async saveHandoff(file: unknown, outline: unknown): Promise<WrittenHandoff> {
    // The page names the file, so it can only be one main wrote: never any other path on disk.
    if (typeof file !== "string" || !this.#files.has(file)) throw new Error("MoonVane saves only handoffs it wrote.");
    return editHandoff(file, editedOutlineOf(outline));
  }

  /**
   * Start from a handoff main wrote (`handoff:start`): when the session that wrote it ran a phase of a plan, the new
   * one runs the plan's next (or the same phase for a mid-phase handoff). From one a plan's phase wrote before
   * (History's Start again), the new session starts outside the run so recorded phases keep their sessions and handoffs.
   */
  async startHandoff(file: unknown, mode: unknown, model: unknown): Promise<{ id: string; message: string }> {
    const refused = new Error("MoonVane starts only from handoffs it wrote.");
    if (typeof file !== "string") throw refused;
    const sessions = this.#sessions();
    const source = this.#files.get(file);
    const planned = source ? null : this.#handoffSource(file);
    const from = source?.from ?? planned?.from;
    if (!from) throw refused;
    // Two sessions editing the same folder at once corrupt files (PL1).
    const refuseBusy = () => {
      if (this.#isConversationBusy(sessions, from)) {
        throw new Error(
          "Wait for the previous session's turn to finish, or stop it, before starting the next session.",
        );
      }
    };
    refuseBusy();
    if (!source && planned) {
      const writer = this.#writerOf(from);
      const of = writer?.link;
      return startFromHandoff(
        sessions,
        file,
        { ...planned, of, ...(writer?.provider !== undefined && { provider: writer.provider }) },
        modeOf(mode),
        modelOf(model),
      );
    }
    if (!source) throw refused;
    // Read before the start: a plan file that can't be read leaves the new session outside the run, not unstarted.
    const next = await this.#nextAfter(file, source.from);
    // MoonVane can have started it by itself since the sheet opened. A phase handed off midway is still its writer's.
    if (next && !next.midPhase) this.#refuseTaken(null, next.file, next);
    return this.#startOn(next, () => {
      // Re-check after awaiting the plan file in case a turn started meanwhile.
      refuseBusy();
      const writer = this.#writerOf(from);
      // The next phase takes the place of the one before it, so it stands under what that one was started from.
      const of = next ? (writer?.skill?.of ?? writer?.handoff?.of) : writer?.link;
      const provider = writer?.provider ?? source.provider;
      return startFromHandoff(
        sessions,
        file,
        { ...source, of, ...(provider !== undefined && { provider }) },
        modeOf(mode),
        modelOf(model),
      );
    });
  }

  /** The open session with the Claude Code session `from`, which wrote a handoff. */
  #writerOf(from: string): SessionInfo | undefined {
    const sessions = this.#sessions();
    return sessions.list().find((s) => sessions.claudeSession(s.id) === from);
  }

  /** Starts the next phase from the handoff `file`, where the user picks nothing for it: a coordinator's has what they picked there. */
  #goOn(file: string, { run }: Running): Promise<{ id: string; message: string }> {
    const { mode, model } = this.#sessions().pickedIn?.(run.cwd) ?? { mode: null, model: null };
    return this.startHandoff(file, mode, model);
  }

  #isConversationBusy(sessions: PlansSessions, from: string): boolean {
    return sessions
      .list()
      .some((s) => s.state === "running" && this.#busy.has(s.id) && sessions.claudeSession(s.id) === from);
  }

  /** Has the session `start` starts run the phase `next`, with its message after its own; null for no phase. */
  async #startOn(
    next: NextPhase | null,
    start: () => Promise<{ id: string; message: string }>,
  ): Promise<{ id: string; message: string }> {
    if (!next) return start();
    this.#refuseStarting(next.file, next);
    const pending: StartingPhase = { file: next.file, phase: next.phase, name: nonEmpty(next.name) };
    this.#starting.add(pending);
    try {
      const baseline = await snapshotWorkingTree(next.cwd, next.file);
      const { id, message } = await start();
      await this.#link(id, next.file, next.cwd, pending.phase, pending.name ?? next.name, {
        ...(baseline ? { baseline } : {}),
      });
      return { id, message: `${message}\n\n${next.message}` };
    } finally {
      this.#starting.delete(pending);
    }
  }

  /** Reads a handoff back (`handoff:read`): only one main wrote, a plan ran, or a session started from. */
  async readHandoff(file: unknown, live = false): Promise<WrittenHandoff> {
    // The page names the file, so never any other path.
    if (typeof file !== "string") throw new Error("MoonVane reads only handoffs it wrote or started from.");
    const cwd =
      this.#files.get(file)?.cwd ??
      this.#wrote(file)?.run.cwd ??
      this.#sessions()
        .list()
        .find((s) => s.handoff?.file === file)?.cwd;
    if (cwd === undefined) throw new Error("MoonVane reads only handoffs it wrote or started from.");
    const parsed = readHandoff(await readFile(file, "utf8"));
    if (!live) return { ...parsed, file };
    const uncommitted = await uncommittedCount(cwd);
    if (uncommitted === null) return { ...parsed, file };
    return { ...parsed, checks: { ...parsed.checks, uncommitted }, file };
  }

  /** Ask phase N (`handoff:ask`, HO3c): asks a known plan/handoff session `from` a question in a read-only fork of it. */
  async askPhase(from: unknown, question: unknown): Promise<string> {
    if (typeof from !== "string" || (!SESSION_ID.test(from) && !this.#isKnownSession(from)))
      throw new Error("Ask phase N needs a Claude Code session id.");
    if (typeof question !== "string") throw new Error("Ask phase N needs a question.");
    if (question.length > MAX_ASK_QUESTION)
      throw new Error(`Ask phase N's question is longer than ${MAX_ASK_QUESTION} characters.`);
    const asked = question.trim();
    if (!asked) throw new Error("Ask phase N needs a question.");
    if (!this.#isKnownSession(from)) throw new Error("MoonVane asks only sessions from a plan run or handoff.");
    const writer = this.#writerOf(from);
    const saved = [...this.#files.values()].find((f) => f.from === from);
    const agy = antigravityHistorySession(from);
    const isAntigravity = writer?.provider === "antigravity" || saved?.provider === "antigravity" || agy !== null;
    // The folder comes from the session's own record/transcript, never from the page.
    try {
      const cwd = isAntigravity
        ? (agy?.cwd ??
          writer?.cwd ??
          saved?.cwd ??
          this.#runs.find((r) => r.phases.some((p) => p.session === from))?.cwd)
        : sessionCwd(from, this.#projects);
      if (!cwd) throw new Error(`Couldn't find the folder for session ${from}.`);
      return await this.#deps.ask(
        askSessionReadRequest({
          cwd,
          sessionId: from,
          question: asked,
          ...(isAntigravity && { provider: "antigravity" }),
        }),
        answerOf,
      );
    } catch (err) {
      this.#deps.log.error(`asking session ${from}`, err);
      throw err;
    }
  }

  #isKnownSession(from: string): boolean {
    if ([...this.#files.values()].some((f) => f.from === from)) return true;
    if (this.#runs.some((r) => r.phases.some((p) => p.session === from))) return true;
    const sessions = this.#deps.sessions();
    if (!sessions) return false;
    return sessions.list().some((s) => s.handoff?.from === from || sessions.claudeSession(s.id) === from);
  }

  #sessions(): PlansSessions {
    const sessions = this.#deps.sessions();
    if (!sessions) throw new Error("Sessions are not ready yet");
    return sessions;
  }

  #view(id: string): PlanView | null {
    const running = this.#running.get(id);
    const followed = running && this.#followed.get(running.run.file);
    if (!running || !followed) return null;
    const phases = followed.plan?.phases ?? [];
    const holding = this.#waitingTurn.get(id)?.holding;
    const isLeft = hasPhaseLeft({ phases, current: running.phase });
    return {
      file: relative(running.run.cwd, running.run.file),
      path: running.run.file,
      title: followed.plan?.title ?? null,
      phases: phases.map(({ number, name, done }) => ({ number, name, done })),
      current: running.phase,
      handoffs: running.run.phases
        .filter((p) => {
          if (p.handoff === undefined) return false;
          // A phase removed from the plan file keeps its history record, but must not attach to another phase at that number.
          if (!followed.plan || !p.name) return true;
          return phases.some((ph) => ph.number === p.phase && ph.name === p.name);
        })
        .map((p) => {
          const phaseDone = phases.find((ph) => ph.number === p.phase)?.done === true;
          const isMid = !phaseDone && !p.ended && !this.#phaseEnded(running.run.file, p.phase, p.name ?? null);
          return {
            number: p.phase,
            file: p.handoff ?? "",
            tokens: p.tokens ?? null,
            ...(isMid ? { midPhase: true as const } : {}),
          };
        }),
      error: followed.error,
      ...(holding ? { holdingHandoff: holding } : {}),
      ...(isLeft && this.#waitsForYou(id, running) ? { waits: true as const } : {}),
      ...(running.paused ? { paused: running.paused } : {}),
    };
  }

  /** Whether the phase session `id` runs ended, no later one runs, and MoonVane starts none by itself. */
  #waitsForYou(id: string, running: Running): boolean {
    if (running.left || !this.#hasEnded(running) || this.#waitingTurn.has(id) || this.#advancing.has(id)) return false;
    return ![...this.#running.values()].some((r) => r.run === running.run && r.phase > running.phase);
  }

  async #nextPhase(
    file: string,
    cwd: string,
    commitEachPhase?: boolean,
  ): Promise<{ phase: number; name: string; message: string }> {
    const plan = readPlan(await readFile(file, "utf8"));
    const phase = plan.phases.find((p) => !p.done);
    if (!phase) throw new Error(`Every phase of ${relative(cwd, file)} is done`);
    return {
      phase: phase.number,
      name: phase.name,
      message: phaseMessage(phase, relative(cwd, file), commitEachPhase),
    };
  }

  /** `#after`, or null with a line in the log when the plan file can't be read. */
  #nextAfter(file: string, from: string) {
    return this.#after(file, from).catch((err: unknown) => {
      this.#deps.log.error("finding the plan phase after a handoff", err);
      return null;
    });
  }

  /** The phase a session started from handoff `file`, written by Claude Code session `from`, runs; null for none. */
  async #after(file: string, from: string): Promise<NextPhase | null> {
    // The session can have run another phase, or another plan's, since it wrote this one.
    const last = this.#wrote(file) ?? this.#lastRan(from);
    if (!last) return null;
    const { run, ran } = last;
    const plan = this.#followed.get(run.file)?.plan ?? readPlan(await readFile(run.file, "utf8"));
    const own = locatePhase({ phase: ran.phase, name: ran.name ?? null }, null, plan.phases);
    // A handoff written mid-phase (HO4c) goes on with that phase; one written once it ended goes on to the next not
    // done, even when the ended phase's boxes aren't all ticked yet.
    const isMidPhase = own !== null && !own.done && !ran.ended && !this.#phaseEnded(run.file, own.number, own.name);
    const phase = isMidPhase ? own : nextLeft(plan.phases, own, ran.phase);
    if (!phase) return null;
    return {
      file: run.file,
      cwd: run.cwd,
      phase: phase.number,
      name: phase.name,
      message: phaseMessage(phase, relative(run.cwd, run.file), run.commitEachPhase),
      midPhase: isMidPhase,
    };
  }

  async #writeHandoffFrom(id: string): Promise<WrittenHandoff> {
    const sessions = this.#sessions();
    const info = sessions.list().find((s) => s.id === id);
    if (!info) throw new Error(`No session ${id}`);
    if (info.coordinator) throw new Error("A coordinator can't hand off: it has no work of its own.");
    const sessionId = sessions.claudeSession(id);
    if (!sessionId) throw new Error("This session has no conversation to hand off yet");
    // The next session would have every tool, in the teammate's folder and on the word of a Claude that read its branch.
    if (isMarkedReadOnly(sessionId)) throw new Error("A read-only session can't hand off: the next one could write.");
    // Kept from here: another phase can start in the session while it writes, and the handoff isn't that one's.
    const running = this.#running.get(id);
    const request = handoffReadRequest({
      cwd: info.cwd,
      sessionId,
      inPlan: Boolean(running),
      ...(info.provider !== undefined && { provider: info.provider }),
    });
    const ask = () => this.#deps.ask(request, handoffReplyOf);
    const rawOutline = await ask().catch((err: unknown) => {
      // The agent misses the form now and then, and mostly gets it right the next time.
      if (!(err instanceof Error) || err.message !== wrongForm(request.what)) throw err;
      this.#deps.log.warn(`asking session ${id} for its handoff again: ${err.message}`);
      return ask();
    });
    // Read now: a box ticked or a phase edit a moment ago may not have reached the watcher yet.
    const prev = running ? (this.#followed.get(running.run.file)?.plan?.phases ?? null) : null;
    const plan = running ? await this.#freshPlan(running) : null;
    const own = running && plan ? locatePhase(running, prev, plan.phases) : null;
    const outline = midPhase(rawOutline, this.#openSteps(running, own));
    const transcript =
      info.provider !== undefined && info.provider !== "claude"
        ? ""
        : await readFile(findTranscript(sessionId, this.#projects), "utf8");
    const checks = await this.#check(info.cwd, transcript, this.#deps.yourPulls());
    const target = this.#handoffTarget(info, running, plan, own);
    const written = await saveHandoff(info.cwd, target.title, outline, checks, target.phases);
    this.#files.set(written.file, {
      cwd: info.cwd,
      from: sessionId,
      item: info.item ?? null,
      folders: info.folders ?? [],
      original: written.outline,
      ...(info.provider !== undefined && { provider: info.provider }),
    });
    await this.#handedOff(id, running, sessionId, written.file, checks.tokens);
    return written;
  }

  async #handedOff(
    id: string,
    running: Running | undefined,
    claude: string,
    file: string,
    tokens: number | null,
  ): Promise<void> {
    if (!running || !this.#running.has(id)) return;
    this.#learn(running, claude);
    const ran = running.run.phases.find((p) => samePhase(p, running) && p.session === claude);
    if (!ran) return;
    ran.handoff = file;
    if (this.#hasEnded(running)) delete ran.midPhase;
    else ran.midPhase = true;
    ran.tokens = tokens;
    if (!this.#continuing.has(id)) delete running.paused;
    this.#clearNeed(id);
    await this.#save();
    this.#push(running.run.file);
  }

  #handoffSource(file: string): { cwd: string; from: string } | null {
    const wrote = this.#wrote(file);
    return wrote && { cwd: wrote.run.cwd, from: wrote.ran.session };
  }

  /** The phase that wrote handoff `file`, of any plan. */
  #wrote(file: string): { run: PlanRun; ran: RanPhase } | null {
    for (const run of this.#runs) {
      const ran = run.phases.find((p) => p.handoff === file);
      if (ran) return { run, ran };
    }
    return null;
  }

  #folder(cwd: unknown): string {
    if (typeof cwd !== "string") throw new Error("A plan run's folder must be a string");
    return this.#deps.folder(cwd);
  }

  /** The open session a phase is to run in, or why it can't. */
  #joinable(id: unknown): { id: string; cwd: string } {
    if (typeof id !== "string") throw new Error("A session id must be a string");
    const info = this.#sessions()
      .list()
      .find((s) => s.id === id);
    if (!info) throw new Error(`No session ${id}`);
    const claude = this.#sessions().claudeSession(id);
    if (info.readOnly || (claude !== null && isMarkedReadOnly(claude)))
      throw new Error("A read-only session can't run a phase: Claude can't change files in it.");
    if (info.coordinator) throw new Error("A coordinator can't run a phase: it can't change files.");
    if (info.state === "stopped") throw new Error("The session isn't running. Restart it to run a phase in it.");
    return { id, cwd: info.cwd };
  }

  /**
   * Has session `id`, which is about to start in `cwd`, run the first phase of the plan `file` that isn't done.
   * Resolves with what that phase asks of it.
   */
  async begin(id: string, file: string, cwd: string, commitEachPhase: boolean): Promise<string> {
    const { phase, name, message } = await this.#nextPhase(file, cwd, commitEachPhase);
    this.#refuseTaken(id, file, { phase, name });
    // It is saved once the session's conversation is known, with the phase.
    await this.#link(id, file, cwd, phase, name, { commitEachPhase, saveCommit: false });
    return message;
  }

  /** Has open session `id` run `phase`, whatever it did before: the phases it ran keep their records. */
  async #join(
    id: string,
    file: string,
    cwd: string,
    phase: number,
    name: string,
    message: string,
    commitEachPhase?: boolean,
  ): Promise<void> {
    // Again: the file dialog can stay open while the session stops or is archived.
    this.#joinable(id);
    this.#refuseTaken(id, file, { phase, name });
    const claude = this.#sessions().claudeSession(id);
    // The last phase's checks, shown or still running, aren't this one's.
    this.#cancelWait(id);
    this.#checkGen.set(id, (this.#checkGen.get(id) ?? 0) + 1);
    if (this.#done.delete(id)) this.#deps.onPhaseDone(id, null);
    this.#clearNeed(id);
    const run = await this.#link(id, file, cwd, phase, name, {
      joined: { sent: false, waits: message },
      ...(claude === null ? {} : { claude }),
      ...(commitEachPhase === undefined ? {} : { commitEachPhase }),
      saveCommit: claude === null,
    });
    const running = this.#running.get(id);
    const current = { phase: running?.phase ?? phase, name: running?.name ?? nonEmpty(name) };
    // A phase said done but never ticked is still the plan's next: it runs again, so it can end again.
    this.#clearPhaseState(file, current);
    if (claude === null) return;
    // Its conversation is known already, so no later sync would bring it.
    const { ended: _, ...own } = run.phases.find((p) => samePhase(p, current) && p.session === claude) ?? {
      phase: current.phase,
      ...(current.name ? { name: current.name } : {}),
      session: claude,
    };
    this.#record(run, { ...own, phase: current.phase, ...(current.name ? { name: current.name } : {}) });
    await this.#save();
  }

  /** Has the session `start` starts run `phase`, and takes it from those that ran it before; resolves with its id. */
  async #runInNew(
    start: () => Promise<string>,
    file: string,
    cwd: string,
    phase: number,
    name: string,
    commitEachPhase?: boolean,
  ): Promise<string> {
    this.#refuseTaken(null, file, { phase, name });
    const pending: StartingPhase = { file, phase, name: nonEmpty(name) };
    this.#starting.add(pending);
    try {
      const prevSpawning = this.#spawningRun;
      this.#spawningRun = this.#runs.find((r) => r.file === file) ?? null;
      let started: Promise<string>;
      try {
        started = start();
      } finally {
        this.#spawningRun = prevSpawning;
      }
      const id = await started;
      await this.#link(
        id,
        file,
        cwd,
        pending.phase,
        pending.name ?? name,
        commitEachPhase === undefined ? {} : { commitEachPhase },
      );
      const running = this.#running.get(id);
      const current = { phase: running?.phase ?? pending.phase, name: running?.name ?? pending.name };
      // As in `#join`: a phase said done but never ticked runs again, so it can end again.
      this.#clearPhaseState(file, current);
      for (const [before, other] of this.#running) {
        if (before === id || other.run.file !== file || !samePhase(other, current)) continue;
        this.#cancelWait(before);
        this.#checkGen.set(before, (this.#checkGen.get(before) ?? 0) + 1);
        if (this.#done.delete(before)) this.#deps.onPhaseDone(before, null);
      }
      return id;
    } finally {
      this.#starting.delete(pending);
    }
  }

  /** Throws when a session other than `id` (null for one about to start) still does `target`. */
  #refuseTaken(id: string | null, file: string, target: PhaseRef): void {
    this.#refuseStarting(file, target);
    const taken = this.#takenBy(id, file, target);
    if (taken !== null)
      throw new Error(
        `Phase ${target.phase} already runs in the session "${taken}". Run it there, or archive that one first.`,
      );
  }

  #refuseStarting(file: string, target: PhaseRef): void {
    if ([...this.#starting].some((s) => s.file === file && samePhase(s, target)))
      throw new Error(`A session for phase ${target.phase} is starting already.`);
  }

  /** The session other than `from` that has the phase after its own, by name; throws while one is starting on it. */
  #hasNext(from: string, next: NextPhase): string | null {
    this.#refuseStarting(next.file, next);
    return this.#takenBy(from, next.file, next);
  }

  /** The session other than `id` that still does `target`, by name: a second Claude would do it in one folder. */
  #takenBy(id: string | null, file: string, target: PhaseRef): string | null {
    const holder = this.#holder(file, target);
    if (!holder || holder.info.id === id || this.#hasEnded(holder.running)) return null;
    const { info } = holder;
    return info.own && !info.title ? `${numberOfKey(info.own)} ${info.own.title}` : sessionName(info);
  }

  /** The session that has `target`: the last to start on it of those that haven't stopped. */
  #holder(file: string, target: PhaseRef): { info: SessionInfo; running: Running } | null {
    const on = this.#sessions()
      .list()
      .flatMap((info) => {
        const running = this.#running.get(info.id);
        const stopped = info.state === "stopped" || info.stoppedAt !== undefined;
        return !stopped && running?.run.file === file && samePhase(running, target) ? [{ info, running }] : [];
      });
    return on.sort((a, b) => b.running.order - a.running.order)[0] ?? null;
  }

  #runOf(file: string, cwd: string, commitEachPhase?: boolean): { run: PlanRun; dirty: boolean } {
    let run = this.#runs.find((r) => r.file === file);
    if (!run) {
      run = { file, cwd, phases: [] };
      this.#runs.push(run);
    }
    let dirty = false;
    if (commitEachPhase !== undefined && run.commitEachPhase !== commitEachPhase) {
      run.commitEachPhase = commitEachPhase;
      dirty = run.phases.length > 0;
    }
    return { run, dirty };
  }

  async #link(
    id: string,
    file: string,
    cwd: string,
    phase: number,
    name: string,
    known: Pick<Running, "claude" | "joined" | "baseline"> & { commitEachPhase?: boolean; saveCommit?: boolean } = {},
  ): Promise<PlanRun> {
    const { commitEachPhase, saveCommit = true, ...runningKnown } = known;
    const { run, dirty } = this.#runOf(file, cwd, commitEachPhase);
    const running: Running = { run, phase, name: nonEmpty(name), order: ++this.#order, ...runningKnown };
    this.#running.set(id, running);
    // Notify immediately before awaiting `#follow(file)` so any joined or concurrent trust card closes without delay.
    if (this.#planTrust.has(run)) this.#deps.onPlanTrusted?.(id);
    if (dirty && saveCommit) await this.#save();
    await this.#follow(file);
    // Reconcile in case the plan shifted while the new session was starting.
    const plan = this.#followed.get(file)?.plan;
    const hit = plan ? locatePhase(running, null, plan.phases) : null;
    if (hit) {
      running.phase = hit.number;
      running.name = nonEmpty(hit.name);
    }
    // Starting a later phase supersedes any earlier phase that was waiting paused on relaunch.
    let clearedPaused = false;
    for (const [otherId, other] of this.#running) {
      if (otherId !== id && other.run === run && other.paused && running.phase >= other.phase) {
        delete other.paused;
        clearedPaused = true;
      }
    }
    const before = this.phasesBefore(id);
    if (before.length > 0) this.#deps.onPhaseLinked(id, before);
    this.#clearNeedsForRun(run, id);
    if (clearedPaused) this.#push(file);
    else {
      // The page may have asked for this session's plan as the session appeared, before it was linked.
      const view = this.#view(id);
      if (view) this.#notifyPlanChanged(id, view);
    }
    return run;
  }

  /** The open sessions whose phases of the plan come before the one session `id` runs, which stands for them all; the latest last. */
  phasesBefore(id: string): string[] {
    const here = this.#running.get(id);
    if (!here) return [];
    // Session ids count up, so of a phase run twice the later id is the newer session.
    const order = [...this.#running]
      .filter(([, r]) => r.run === here.run)
      .sort(([a, x], [b, y]) => x.phase - y.phase || Number(a) - Number(b))
      .map(([other]) => other);
    return order.slice(0, order.indexOf(id));
  }

  /** Notes the Claude Code session that runs a phase; true when it is new. */
  #learn(running: Running, claude: string): boolean {
    const { run, phase, name } = running;
    const record = run.phases.find((p) => samePhase(p, running));
    if (record?.session === claude) return false;
    // A session started from a mid-phase handoff has taken this phase over: its writer, still open, leaves it be.
    if (record && running.claude !== undefined && record.session !== running.claude) return false;
    const later = [...this.#running.values()].filter((r) => r.run === run && r.order > running.order);
    if (record && later.some((r) => samePhase(r, running) && r.claude === record.session)) {
      // Stopped before its first turn, it lost the phase before it was known.
      running.claude = claude;
      return false;
    }
    if (record && running.claude === undefined) running.replaced = record;
    running.claude = claude;
    const ended = this.#phaseEnded(run.file, phase, name) ? { ended: true as const } : {};
    this.#record(run, { phase, ...(name ? { name } : {}), session: claude, ...ended });
    return true;
  }

  /**
   * A closed session that had taken a phase over and didn't end it gives the phase's record back to the open session
   * that has it now; true when it did. One that wrote a handoff keeps it: a session started from that goes on in the plan.
   */
  #giveBack(closed: Running): boolean {
    const { run, phase, name, claude, replaced } = closed;
    const own = this.#ranOf(closed);
    if (claude === undefined || own?.session !== claude || own.handoff !== undefined || this.#hasEnded(closed))
      return false;
    const now = [...this.#running.values()]
      .filter((r) => r.run === run && samePhase(r, closed))
      .reduce<Running | null>((last, one) => (last && last.order > one.order ? last : one), null);
    if (now?.claude === undefined || now.claude === claude) return false;
    this.#record(
      run,
      replaced?.session === now.claude ? replaced : { phase, ...(name ? { name } : {}), session: now.claude },
    );
    return true;
  }

  /** Puts `ran` in its run as the last phase started, in place of the phase's record before it. */
  #record(run: PlanRun, ran: RanPhase): void {
    const order = 1 + Math.max(0, ...this.#runs.flatMap((r) => r.phases.map((p) => p.order ?? 0)));
    run.phases = [...run.phases.filter((p) => !samePhase(p, ran)), { ...ran, order }];
  }

  /** The last phase Claude Code session `claude` ran, of any plan. */
  #lastRan(claude: string): { run: PlanRun; ran: RanPhase } | null {
    return this.#runs
      .flatMap((run) => run.phases.filter((p) => p.session === claude).map((ran) => ({ run, ran })))
      .reduce<{ run: PlanRun; ran: RanPhase } | null>(
        (last, one) => (last && (last.ran.order ?? 0) > (one.ran.order ?? 0) ? last : one),
        null,
      );
  }

  /** Computes paused-on-relaunch metadata when `running`'s phase finished, none ran after it and another one remains. */
  #pausedFor(running: Running, ran: RanPhase, plan: Plan): PausedPlan | undefined {
    const own = locatePhase(running, null, plan.phases);
    if (!own || (!own.done && !ran.ended)) return undefined;
    const next = nextLeft(plan.phases, own, own.number);
    if (!next) return undefined;
    // If a later phase already ran in this run, the plan moved on already.
    if (running.run.phases.some((p) => p.phase > own.number)) return undefined;
    const handoff = ran.handoff === undefined || ran.midPhase ? {} : { handoff: ran.handoff };
    return { phase: own.number, name: own.name, nextPhase: next.number, nextName: next.name, ...handoff };
  }

  /** The run and phase of a session that came back after a launch, found by its Claude Code session; true when saved records updated. */
  async #find(id: string, claude: string): Promise<boolean> {
    const last = this.#lastRan(claude);
    if (!last) return false;
    const { run, ran } = last;
    const running: Running = { run, phase: ran.phase, name: nonEmpty(ran.name), order: ++this.#order, claude };
    this.#running.set(id, running);
    await this.#follow(run.file);
    let changed = false;
    const plan = this.#followed.get(run.file)?.plan;
    if (plan) {
      // Re-locate every saved phase in this run in case phases moved while MoonVane was closed, or backfill names from an older `plans.json`.
      changed = remapSaved(run.phases, null, plan.phases);
      running.phase = ran.phase;
      running.name = nonEmpty(ran.name);
      const paused = this.#pausedFor(running, ran, plan);
      const wentOn = this.#wentOn.delete(id) && !paused?.handoff;
      if (wentOn && (ran.ended || locatePhase(running, null, plan.phases)?.done))
        this.#endPhase(id, running, this.#endedState(running, plan));
      else if (paused) this.#pause(id, running, paused, plan);
      else this.#needsYouIfCut(id, running, plan);
    }
    this.#push(run.file);
    return changed;
  }

  /** Marks a phase ended/ticked in memory, so later unrelated edits to the plan file don't re-trigger auto progression. */
  #endedState(running: Running, plan: Plan): PhaseState {
    const state = this.#phaseState(running.run.file, running.phase, running.name);
    state.ended = true;
    if (locatePhase(running, null, plan.phases)?.done) state.ticked = true;
    return state;
  }
  /** Puts a phase in Needs you that finished before MoonVane closed, with one after it that hasn't started. */
  #pause(id: string, running: Running, paused: PausedPlan, plan: Plan): void {
    running.paused = paused;
    this.#endedState(running, plan);
    const label = paused.name ? `Phase ${paused.phase} (${paused.name})` : `Phase ${paused.phase}`;
    this.#setNeed(
      id,
      "stopped",
      paused.handoff
        ? `${label} finished before MoonVane closed, and the next phase didn't start. Open the phase to continue.`
        : `${label} finished before MoonVane closed. Open the phase to write its handoff and continue.`,
      { quiet: true },
    );
  }

  /** Puts a phase in Needs you that MoonVane closed in the middle of. */
  #needsYouIfCut(id: string, running: Running, plan: Plan): void {
    if (!this.#cutOff(id) || this.#openSteps(running, locatePhase(running, null, plan.phases)) === null) return;
    const message = "MoonVane closed while Claude worked on the phase. Open it to go on, or to hand off.";
    this.#setNeed(id, "stopped", message, { quiet: true });
  }

  /** Whether MoonVane closed in the middle of the last turn of session `id`, and nobody went on with it since. */
  #cutOff(id: string): boolean {
    const info = this.#deps
      .sessions()
      ?.list()
      .find((s) => s.id === id);
    return info?.cut !== undefined && info.cutBeside === undefined;
  }

  /** Reads `running`'s plan file fresh, falling back to the last parsed plan if the file is gone or unreadable. */
  #freshPlan(running: Running): Promise<Plan | null> {
    return readFile(running.run.file, "utf8")
      .then(readPlan)
      .catch(() => this.#followed.get(running.run.file)?.plan ?? null);
  }

  /**
   * The checkboxes still open in the phase `running` runs, while that phase isn't done: a mid-phase
   * handoff's next steps (HO4c). Null outside a plan, or once the phase ended, ticked or said done by Claude.
   */
  #openSteps(running: Running | undefined, own: PlanPhase | null): string[] | null {
    if (!running || this.#hasEnded(running)) return null;
    return own && !own.done ? own.open : null;
  }

  /** Where a handoff is saved and which phases it joins: the plan's own folder and phase numbers while running a plan. */
  #handoffTarget(
    info: SessionInfo,
    running: Running | undefined,
    plan: Plan | null,
    own: PlanPhase | null,
  ): { title: string; phases?: { from: number; to: number } } {
    if (!running) return { title: sessionName(info) };
    const from = own?.number ?? running.phase;
    // Target the next undone phase (matching PlanPane's `Handoff N → N+1` and History's `nextPhase`);
    // repeated handoffs for the same phase (e.g. mid-phase then end-of-phase) disambiguate via `writeExclusive`.
    const next = plan && nextLeft(plan.phases, own, from + 1);
    const to = next?.number ?? from + 1;
    const title =
      info.item?.title.trim() ||
      plan?.title?.trim() ||
      relative(running.run.cwd, running.run.file).replace(/\.md$/i, "") ||
      basename(running.run.file);
    return { title, phases: { from, to } };
  }

  /** How full a past session's context was at its end, for History's plans; read again only when its transcript changed. */
  async #phaseTokens(sessionId: string): Promise<number | null> {
    if (!SESSION_ID.test(sessionId) || antigravityHistorySession(sessionId) !== null) return null;
    const known = this.#tokensCache.get(sessionId);
    const file = known?.file ?? findTranscript(sessionId, this.#projects);
    const { mtimeMs } = await stat(file);
    if (known?.file === file && known.mtimeMs === mtimeMs) return known.tokens;
    const tokens = contextTokens(await readFile(file, "utf8"));
    this.#tokensCache.set(sessionId, { file, mtimeMs, tokens });
    return tokens;
  }

  async #follow(file: string): Promise<void> {
    const existing = this.#followed.get(file);
    if (existing) {
      await existing.reading;
      return;
    }
    const followed: Followed = {
      plan: null,
      text: null,
      shrank: false,
      error: null,
      stop: null,
      reading: Promise.resolve(),
    };
    this.#followed.set(file, followed);
    try {
      followed.stop = watchFile(
        file,
        () => void this.#syncFile(file),
        (err) => this.#deps.onRunError(err),
      );
    } catch (err) {
      // A folder gone since the run started: the strip says so, as for a file that isn't a plan any more.
      followed.error = err instanceof Error ? err.message : String(err);
      return;
    }
    followed.reading = this.#read(file);
    await followed.reading;
  }

  /** Serializes read + remap per file so bursty editor saves and `phase_done` never compare against a stale snapshot. */
  #syncFile(file: string, asked = false): Promise<void> {
    const followed = this.#followed.get(file);
    if (!followed) return Promise.resolve();
    followed.reading = followed.reading.then(async () => {
      if (this.#followed.get(file) !== followed) return;
      const { plan: before, text } = followed;
      await this.#read(file);
      // The watcher can tell twice of one write, so the same text again doesn't show that the write was whole.
      if (asked || followed.text !== text) {
        followed.shrank = (followed.plan?.phases.length ?? 0) < (before?.phases.length ?? 0);
      }
      this.#edited(file, before);
    });
    return followed.reading;
  }

  async #read(file: string): Promise<void> {
    const followed = this.#followed.get(file);
    if (!followed) return;
    try {
      const text = await readFile(file, "utf8");
      followed.plan = readPlan(text);
      followed.text = text;
      followed.error = null;
    } catch (err) {
      followed.error = err instanceof Error ? err.message : String(err);
    }
  }

  /**
   * Re-maps live sessions, saved phase records, phase lifecycle states and Phase done cards for `file` when phases
   * moved, were added, removed, or renamed. Returns the matched phase per live session on `file` (null if missing).
   */
  #remap(file: string, before: Plan | null, plan: Plan): Map<string, PlanPhase | null> {
    const prev = before?.phases ?? null;
    const located = new Map<string, PlanPhase | null>();
    for (const [id, running] of this.#running) {
      if (running.run.file !== file) continue;
      const hit = locatePhase(running, prev, plan.phases);
      located.set(id, hit);
      if (!hit) continue;
      const hitName = nonEmpty(hit.name);
      running.phase = hit.number;
      running.name = hitName;
      if (running.replaced) {
        running.replaced.phase = hit.number;
        if (hitName) running.replaced.name = hitName;
      }
    }
    const savedChanged = this.#remapRuns(file, prev, plan.phases);
    this.#remapPhaseStates(file, prev, plan.phases);
    this.#remapDoneCards(file, prev, plan.phases);
    this.#remapNeeds(file, plan);
    if (savedChanged) void this.#save();
    return located;
  }

  #remapNeeds(file: string, plan: Plan): void {
    let changed = false;
    for (const [id, running] of this.#running) {
      if (running.run.file !== file) continue;
      const need = this.#needs.get(id);
      if (!need) continue;
      const title = plan.title ?? relative(running.run.cwd, running.run.file);
      const phases = plan.phases.length;
      if (need.plan === title && need.phase === running.phase && need.phases === phases) continue;
      this.#needs.set(id, { ...need, plan: title, phase: running.phase, phases });
      changed = true;
    }
    if (changed) this.#deps.onNeedsChanged?.(this.needs(), true);
  }

  #remapRuns(file: string, prev: readonly PlanPhase[] | null, after: readonly PlanPhase[]): boolean {
    let changed = false;
    for (const run of this.#runs) {
      if (run.file === file && remapSaved(run.phases, prev, after)) changed = true;
    }
    return changed;
  }

  #remapPhaseStates(file: string, prev: readonly PlanPhase[] | null, after: readonly PlanPhase[]): void {
    for (const target of [...this.#phases, ...this.#starting]) {
      if (target.file !== file) continue;
      const hit = locatePhase(target, prev, after);
      if (!hit) continue;
      target.phase = hit.number;
      target.name = nonEmpty(hit.name) ?? target.name;
    }
  }

  #remapDoneCards(file: string, prev: readonly PlanPhase[] | null, after: readonly PlanPhase[]): void {
    for (const [id, running] of this.#running) {
      if (running.run.file !== file) continue;
      const done = this.#done.get(id);
      if (!done) continue;
      const hit = locatePhase({ phase: done.phase, name: done.name }, prev, after);
      if (!hit || (done.phase === hit.number && done.name === hit.name)) continue;
      const updated = { ...done, phase: hit.number, name: hit.name };
      this.#done.set(id, updated);
      this.#deps.onPhaseDone(id, updated);
    }
  }

  #snapshotDone(file: string, before: Plan | null): Map<string, boolean | undefined> {
    const wasDone = new Map<string, boolean | undefined>();
    if (!before) return wasDone;
    for (const [id, running] of this.#running) {
      if (running.run.file !== file) continue;
      wasDone.set(id, before.phases.find((p) => samePhase({ phase: p.number, name: p.name }, running))?.done);
    }
    return wasDone;
  }

  #reconcilePaused(file: string, plan: Plan | null): void {
    if (!plan) return;
    for (const [id, running] of this.#running) {
      if (running.run.file === file && running.paused) this.#reconcilePausedOne(id, file, running, plan);
    }
  }

  #reconcilePausedOne(id: string, file: string, running: Running, plan: Plan): void {
    const ran = this.#ranOf(running);
    const own = locatePhase(running, null, plan.phases);
    if (ran?.ended && own && !own.done) {
      delete ran.ended;
      void this.#save();
    }
    const paused = ran ? this.#pausedFor(running, ran, plan) : undefined;
    if (paused) {
      running.paused = paused;
      return;
    }
    delete running.paused;
    this.#clearNeed(id);
    if (!own || own.done) return;
    const state = this.#phaseState(file, running.phase, running.name);
    state.ended = false;
    state.ticked = false;
  }

  /**
   * After an edit: every session on the file sees it, and one whose phase the edit ticked ends that phase; a phase
   * done before, as when a session comes back after a launch, ended then.
   */
  #edited(file: string, before: Plan | null): void {
    const followed = this.#followed.get(file);
    const plan = followed?.error === null ? followed.plan : null;
    const wasDone = this.#snapshotDone(file, before);
    const located = plan ? this.#remap(file, before, plan) : null;
    this.#reconcilePaused(file, plan);
    this.#push(file);
    const shrank = followed?.shrank === true;
    for (const [id, running] of this.#running) {
      if (running.run.file === file) {
        this.#editedSession(id, running, file, plan, shrank, wasDone.get(id) === true, located?.get(id));
      }
    }
  }

  #editedSession(
    id: string,
    running: Running,
    file: string,
    plan: Plan | null,
    shrank: boolean,
    wasDone: boolean,
    now: PlanPhase | null | undefined,
  ): void {
    if (plan) this.#replan(id, shrank);
    if (this.#needs.get(id)?.state === "handoff") {
      const view = this.#view(id);
      if (!now || !now.done || (view && finished(view, now.number) !== null)) this.#clearNeed(id);
    }
    // Only a phase present now and not already done before can end: a half-written file can read without it.
    if (!now?.done || wasDone || this.#lost(id, running) || this.#isStopped(id)) return;
    const state = this.#phaseState(file, running.phase, running.name);
    if (state.ticked) return;
    state.ticked = true;
    this.#endPhase(id, running, state);
  }

  #isStopped(id: string): boolean {
    const info = this.#deps
      .sessions()
      ?.list()
      .find((s) => s.id === id);
    return !info || info.state === "stopped" || info.stoppedAt !== undefined;
  }

  #refreshNextPhase(id: string, view: PlanView, done: PhaseDone, nextPhase: PhaseDone["nextPhase"]): void {
    const prev = done.nextPhase;
    if (
      prev?.number === nextPhase?.number &&
      prev?.name === nextPhase?.name &&
      prev?.remaining === nextPhase?.remaining
    ) {
      return;
    }
    const { nextPhase: _old, ...rest } = done;
    const now: PhaseDone = nextPhase ? { ...rest, nextPhase } : rest;
    this.#done.set(id, now);
    this.#syncDoneNeed(id, view, now);
    this.#deps.onPhaseDone(id, now);
  }

  #reopenPlan(id: string, view: PlanView, done: PhaseDone, own: PlanView["phases"][number], plan: string | null): void {
    const nextPhase = plan === null && own.done ? nextPhaseLeft(view, own.number) : undefined;
    const now: PhaseDone = { ...done, ticked: own.done, plan: null, ...(nextPhase ? { nextPhase } : {}) };
    this.#done.set(id, now);
    this.#syncDoneNeed(id, view, now);
    this.#deps.onPhaseDone(id, now);
  }

  /**
   * After an edit: a finished plan's card goes back to its phase's once a box is open again or a phase is added, and the
   * last phase's card becomes the plan's once the others are done too. The cards of earlier phases stay their own.
   */
  #replan(id: string, shrank: boolean): void {
    const [done, view] = [this.#done.get(id), this.#view(id)];
    const own = view?.phases.find((p) => done && samePhase({ phase: p.number, name: p.name }, done));
    if (!done || !view || !own) return;
    const plan = finished(view, done.phase);
    // Said done by Claude without its boxes ticked, a phase counts as done until they are.
    if (done.plan !== null) {
      if (plan === null || (done.ticked && !own.done)) this.#reopenPlan(id, view, done, own, plan);
      return;
    }
    // A half-written file can read without its later phases.
    if (plan !== null && own.done && !shrank && own === view.phases.at(-1)) {
      // Its checks are from when the phase ended, so they run again.
      void this.#checkPhase(id).catch((err: unknown) =>
        this.#deps.log.error(`checking the finished plan of session ${id}`, err),
      );
      return;
    }
    if (done.nextPhase !== undefined && !shrank) {
      this.#refreshNextPhase(id, view, done, plan === null && own.done ? nextPhaseLeft(view, own.number) : undefined);
    }
  }

  /** Marks a phase ended, deferring checks and handoff until Claude's current turn and any queued user messages finish. */
  #endPhase(id: string, running: Running, state: PhaseState): void {
    state.ended = true;
    delete running.left;
    const ran = this.#ranOf(running);
    if (ran && !ran.ended) {
      ran.ended = true;
      void this.#save();
    }
    const queued = (this.#queued.get(id) ?? 0) > 0;
    if (this.#busy.has(id) || queued) {
      const existing = this.#waitingTurn.get(id);
      if (existing) {
        existing.running = running;
        existing.state = state;
        if (queued) this.#markHolding(id, existing);
        return;
      }
      const timer = setTimeout(() => this.#turnTimedOut(id), this.#turnWaitMs);
      timer.unref?.();
      const waiting: WaitingTurn = { running, state, timer };
      this.#waitingTurn.set(id, waiting);
      if (queued) this.#markHolding(id, waiting);
      return;
    }
    this.#finishPhase(id, running, state);
  }

  /** Marks a waiting phase as held for queued user messages when a handoff is pending, and tells Claude once not to start the next phase. */
  #markHolding(id: string, waiting: WaitingTurn): void {
    if (!this.#willAdvance(id, waiting)) return;
    const changed = waiting.holding !== "queued";
    waiting.holding = "queued";
    if (!waiting.noted) {
      waiting.noted = true;
      this.#deps.sessions()?.send(id, {
        type: "context",
        id: `phase-hold-${waiting.running.phase}`,
        text: `Phase ${waiting.running.phase} is complete. Answer the user's queued message, and do not start the next phase; MoonVane will write the handoff and advance once you reply.`,
      });
    }
    if (changed) this.#pushSession(id);
  }

  /** Whether a handoff or next phase will actually run once `waiting` finishes (false for `off` or final phase). */
  #willAdvance(id: string, waiting: WaitingTurn): boolean {
    const phaseEnd = this.#deps.phaseEnd();
    if (phaseEnd === "off" || waiting.state.advanced) return false;
    const view = this.#view(id);
    if (!view) return false;
    const own = view.phases.find((p) => samePhase({ phase: p.number, name: p.name }, waiting.running)) ?? null;
    const last = !nextLeft(view.phases, own, waiting.running.phase);
    const done = own !== null && finished(view, own.number) !== null;
    return !(phaseEnd === "ask" ? done : last);
  }

  #pushSession(id: string): void {
    const view = this.#view(id);
    if (view) this.#notifyPlanChanged(id, view);
  }

  /** Runs phase-end checks and next-step progression from the live view once the turn has settled. */
  #finishPhase(id: string, running: Running, state: PhaseState): void {
    const view = this.#view(id);
    const own = view?.phases.find((p) => samePhase({ phase: p.number, name: p.name }, running)) ?? null;
    // Computed immediately from the live view before any async check runs, so a closed session isn't misread as last.
    const last = !nextLeft(view?.phases ?? [], own, running.phase);
    // Checks and next-step progression run concurrently: slow git/PR checks only fill the card and never block go-on.
    void this.#checkPhase(id).catch((err: unknown) =>
      this.#deps.log.error(`checking phase ${running.phase} of session ${id}`, err),
    );
    const done = view !== null && own !== null && finished(view, own.number) !== null;
    this.#advancing.add(id);
    void this.#advanceAfterPhase(id, running, state, { last, done }).finally(() => {
      this.#advancing.delete(id);
      this.#pushSession(id);
    });
  }

  /** Handles a deferred phase whose turn failed, died, or timed out: shows checks and surfaces the failure if another phase remains. */
  #failWaitingTurn(id: string, waiting: WaitingTurn, error: string): void {
    const { running, state } = waiting;
    if (this.#running.get(id) !== running || this.#lost(id, running)) return;
    this.#pushSession(id);
    void this.#checkPhase(id).catch((err: unknown) =>
      this.#deps.log.error(`checking phase ${running.phase} of session ${id}`, err),
    );
    const view = this.#view(id);
    const own = view?.phases.find((p) => samePhase({ phase: p.number, name: p.name }, running)) ?? null;
    const last = !nextLeft(view?.phases ?? [], own, running.phase);
    const done = view !== null && own !== null && finished(view, own.number) !== null;
    this.#setNeed(
      id,
      "stopped",
      done ? `${error} Open the plan to check the final phase.` : `${error} Open the phase to continue or hand off.`,
    );
    const phaseEnd = this.#deps.phaseEnd();
    if (phaseEnd === "off" || state.advanced || (phaseEnd === "ask" ? done : last)) return;
    state.advanced = true;
    this.#deps.onPhaseNext({ from: id, step: "failed", error, file: null });
  }

  /** Clears stale turn wait and surfaces a failure if a turn never emits `idle` before the safety ceiling, without spawning a concurrent session. */
  #turnTimedOut(id: string): void {
    this.#busy.delete(id);
    this.#interrupted.delete(id);
    const waiting = this.#takeWait(id);
    if (!waiting) return;
    if (waiting.holding) this.#pushSession(id);
    this.#deps.log.warn(
      `session ${id} turn did not end within ${this.#turnWaitMs}ms after phase ${waiting.running.phase} ended; failing handoff wait`,
    );
    this.#failWaitingTurn(id, waiting, "The turn did not end before the handoff timeout.");
  }

  #takeWait(id: string): WaitingTurn | null {
    const waiting = this.#waitingTurn.get(id);
    if (!waiting) return null;
    clearTimeout(waiting.timer);
    this.#waitingTurn.delete(id);
    return waiting;
  }

  #cancelWait(id: string): void {
    const waiting = this.#takeWait(id);
    if (waiting?.holding) this.#pushSession(id);
  }

  /** Reads Claude's JSONL transcript for `sessionId`, or empty text for non-Claude providers. */
  #readTranscript(sessionId: string, provider?: ProviderId): Promise<string> {
    if (provider !== undefined && provider !== "claude") return Promise.resolve("");
    return readFile(findTranscript(sessionId, this.#projects), "utf8");
  }

  async #checkPhase(id: string): Promise<void> {
    const gen = (this.#checkGen.get(id) ?? 0) + 1;
    this.#checkGen.set(id, gen);
    const sessions = this.#deps.sessions();
    const info = sessions?.list().find((s) => s.id === id);
    const claude = info && sessions?.claudeSession(id);
    if (!info || !claude) throw new Error(`Session ${id} has no conversation to check`);
    const transcript = await this.#readTranscript(claude, info.provider);
    const checks = await this.#check(info.cwd, transcript, this.#deps.yourPulls());
    if (this.#checkGen.get(id) !== gen) return;
    const running = this.#running.get(id);
    const view = this.#view(id);
    if (!running || !view) return;
    // Read the phase after async checks complete so any remap while checks ran is reflected in the card.
    const own = view.phases.find((p) => samePhase({ phase: p.number, name: p.name }, running));
    const plan = own ? finished(view, own.number) : null;
    const prevNext = this.#done.get(id)?.nextPhase;
    const nextPhase = plan === null && prevNext && own?.done ? nextPhaseLeft(view, own.number) : undefined;
    const done: PhaseDone = {
      phase: running.phase,
      name: own?.name ?? running.name ?? `Phase ${running.phase}`,
      plan,
      file: basename(view.file),
      ticked: own?.done ?? false,
      tests: checks.tests,
      uncommitted: checks.uncommitted,
      pull: checks.pull,
      tokens: checks.tokens,
      ...(running.run.commitEachPhase === undefined ? {} : { commitEachPhase: running.run.commitEachPhase }),
      ...(nextPhase ? { nextPhase } : {}),
    };
    this.#done.set(id, done);
    this.#deps.onPhaseDone(id, done);
    this.#syncDoneNeed(id, view, done);
  }

  async #advanceAfterPhase(
    from: string,
    running: Running,
    state: PhaseState,
    // `last`: no phase after it is left to start; `done`: none in the whole plan.
    { last, done }: { last: boolean; done: boolean },
  ): Promise<void> {
    const phaseEnd = this.#deps.phaseEnd();
    if (phaseEnd === "off" || state.advanced) return;
    state.advanced = true;
    if (phaseEnd === "ask") {
      if (done) return;
      this.#askHandoffNeed(from, running);
      this.#deps.onPhaseNext({ from, step: "ask" });
      return;
    }
    if (last) return;
    let file: string | null = null;
    try {
      file = (await this.writeHandoff(from)).file;
      // You ran a phase in this session meanwhile: a new session would take that phase from it.
      const now = this.#running.get(from);
      if (now && now !== running) return;
      const source = this.#files.get(file);
      const next = source ? await this.#nextAfter(file, source.from) : null;
      const session = next && this.#hasNext(from, next);
      if (next && session !== null) {
        this.#setNeed(from, "stopped", `Phase ${next.phase} already runs in "${session}". Open the phase to continue.`);
        this.#deps.onPhaseNext({ from, step: "taken", phase: next.phase, session });
        return;
      }
      const started = await this.#goOn(file, running);
      this.#deps.onPhaseNext(startedPhaseNext(from, started, this.planTitleFor(from), next?.phase));
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err);
      this.#setNeed(
        from,
        "stopped",
        `Couldn't start the next phase: ${sentence(error)} Open the phase to continue or hand off.`,
      );
      this.#deps.onPhaseNext({
        from,
        step: "failed",
        error,
        file,
      });
    }
  }

  /** True while session `id` still owns an unfinished phase that hasn't been superseded by a later phase (PL8). */
  #isActivePhase(id: string, running: Running): boolean {
    if (this.#lost(id, running) || this.#hasEnded(running)) return false;
    for (const [otherId, other] of this.#running) {
      if (otherId !== id && other.run === running.run && other.phase > running.phase && other.order > running.order)
        return false;
    }
    return true;
  }

  /** Puts an Ask-mode finished phase in Needs you so the user sees it without popping the sheet over another view (PL8). */
  #askHandoffNeed(id: string, running: Running): void {
    const view = this.#view(id);
    if (!view) return;
    const own = view.phases.find((p) => samePhase({ phase: p.number, name: p.name }, running)) ?? null;
    const phase = own?.number ?? running.phase;
    const next = nextLeft(view.phases, own, phase + 1);
    const name = own?.name ?? running.name;
    const label = name ? `Phase ${phase} (${name})` : `Phase ${phase}`;
    const target = next ? `to start Phase ${next.number}` : "to continue";
    this.#setNeed(id, "handoff", `${label} is done on Ask. Review the handoff ${target}.`, {
      quiet: this.#lookingAt === id,
    });
  }

  /** Surfaces a finished plan whose final test run failed in Needs you, and clears it if tests pass (PL8). */
  #syncDoneNeed(id: string, view: PlanView, done: PhaseDone): void {
    if (done.plan === null || done.tests?.result !== "failed" || this.#lookingAt === id) {
      if (this.#needs.get(id)?.state === "tests-failed") this.#clearNeed(id);
      return;
    }
    const total = view.phases.length;
    const count = done.tests.count;
    const detail = count !== null && count > 0 ? ` (${count} ${count === 1 ? "failure" : "failures"})` : "";
    this.#setNeed(
      id,
      "tests-failed",
      `All ${total} ${total === 1 ? "phase" : "phases"} finished, but the final test run failed${detail}.`,
    );
  }

  #setNeed(id: string, state: PlanNeed["state"], message: string, opts?: { quiet?: boolean }): void {
    const running = this.#running.get(id);
    const view = this.#view(id);
    if (!running || !view) return;
    const own = view.phases.find((p) => samePhase({ phase: p.number, name: p.name }, running)) ?? null;
    this.#needs.set(id, {
      sessionId: id,
      plan: view.title ?? view.file,
      folder: basename(running.run.cwd),
      state,
      phase: own?.number ?? running.phase,
      phases: view.phases.length,
      message,
      at: Date.now(),
    });
    this.#deps.onNeedsChanged?.(this.needs(), opts?.quiet === true);
  }

  #clearNeed(id: string): void {
    if (this.#needs.delete(id)) this.#deps.onNeedsChanged?.(this.needs());
  }

  #clearNeedsForRun(run: PlanRun, exceptId?: string): void {
    let changed = false;
    for (const [id, running] of this.#running) {
      if (id !== exceptId && running.run === run && this.#needs.delete(id)) changed = true;
    }
    if (changed) this.#deps.onNeedsChanged?.(this.needs());
  }

  #notifyPlanChanged(id: string, view: PlanView): void {
    this.#deps.onPlanChanged(id, view);
    // The session runs a plan's phase: its host holds the first automatic compact (HO4d).
    this.#deps.sessions()?.send(id, { type: "plan" });
  }

  #push(file: string): void {
    for (const [id, running] of this.#running) {
      const view = running.run.file === file ? this.#view(id) : null;
      if (view) this.#notifyPlanChanged(id, view);
    }
  }

  #phaseState(file: string, phase: number, name: string | null): PhaseState {
    const existing = this.#phases.find((s) => s.file === file && samePhase(s, { phase, name }));
    if (existing) {
      if (existing.name === null && name) existing.name = name;
      return existing;
    }
    const state: PhaseState = { file, phase, name: nonEmpty(name), ended: false, ticked: false, advanced: false };
    this.#phases.push(state);
    return state;
  }

  #phaseEnded(file: string, phase: number, name: string | null): boolean {
    return this.#phases.some((s) => s.file === file && samePhase(s, { phase, name }) && s.ended);
  }

  #clearPhaseState(file: string, target: PhaseRef): void {
    for (let i = this.#phases.length - 1; i >= 0; i -= 1) {
      const s = this.#phases[i];
      if (s && s.file === file && samePhase(s, target)) this.#phases.splice(i, 1);
    }
  }

  /** Whether another session has the phase now: it took it over from a mid-phase handoff's writer, or runs it again. */
  #lost(id: string, running: Running): boolean {
    const holder = this.#holder(running.run.file, running);
    return holder !== null && holder.info.id !== id;
  }

  /** The phase that `running` runs, as saved, once its Claude Code session is known. */
  #ranOf(running: Running): RanPhase | undefined {
    // Until then the plan's record is of the session that ran the phase before.
    if (running.claude === undefined) return undefined;
    return running.run.phases.find((p) => samePhase(p, running));
  }

  /** Whether the phase `running` runs has ended, in this run or (as plans.json keeps it) an earlier one. */
  #hasEnded(running: Running): boolean {
    return this.#phaseEnded(running.run.file, running.phase, running.name) || this.#ranOf(running)?.ended === true;
  }

  /** One write at a time, each in one rename, so an older list never lands after a newer one. */
  #save(): Promise<void> {
    const runs = this.#runs.filter((r) => r.phases.length > 0);
    this.#saving = this.#saving
      .then(async () => {
        await writeJsonAtomic(this.#deps.file, runs);
      })
      .catch((err: unknown) => this.#deps.onRunError(err));
    return this.#saving;
  }
}

/** The first undone phase left in `view` after `after` (or anywhere in `view`), with how many remain (PL15). */
function nextPhaseLeft(view: PlanView, after: number): NonNullable<PhaseDone["nextPhase"]> | undefined {
  const undone = view.phases.filter((p) => !p.done);
  const next = nextLeft(undone, null, after);
  return next ? { number: next.number, name: next.name, remaining: undone.length } : undefined;
}

/** Ensures `text` ends with a period so following sentences never produce double punctuation. */
function sentence(text: string): string {
  return text.endsWith(".") ? text : `${text}.`;
}
