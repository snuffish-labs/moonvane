// Plan runs, phase checks and handoffs (plan M4, decision 0017): one deep module owning `plans.json` in the profile,
// plan file watchers, phase-end checks and progression, handoff writing/editing/reading/starting, and History's past
// plan list with cached transcript tokens. No Electron import, so tests run it on real files and git repositories.

import { type FSWatcher, watch } from "node:fs";
import { access, readdir, readFile, stat } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import type { Pull } from "@moonvane/azure-devops/protocol";
import { findTranscript, PROJECTS_ROOT, sessionCwd } from "@moonvane/core/cwd";
import {
  askSessionReadRequest,
  type HandoffChecks,
  type HandoffOutline,
  handoffReadRequest,
  outlineOf,
  readHandoff,
} from "@moonvane/core/handoff";
import { SESSION_ID } from "@moonvane/core/history";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { type Plan, readPlan } from "@moonvane/core/plan";
import { isMarkedReadOnly, type ReadOnlyRequest } from "@moonvane/core/read-only";
import type { PhaseEnd } from "../../shared/settings.js";
import type { Log } from "../app/log.js";
import { modelOf, modeOf } from "../app/shell.js";
import type { SessionInfo, SessionItem, Sessions } from "../sessions/sessions.js";
import {
  answerOf,
  contextTokens,
  editHandoff,
  estimateTokens,
  handoffChecks,
  handoffReplyOf,
  midPhase,
  type PhaseNext,
  saveHandoff,
  startFromHandoff,
  type WrittenHandoff,
} from "./handoffs.js";
import type { PhaseDone } from "./phase-checks.js";

/** A run as saved: the plan file, the folder its sessions run in, and the Claude Code session of each phase so far. */
type PlanRun = { file: string; cwd: string; phases: RanPhase[] };
/**
 * A phase that ran: its Claude Code session, and once it wrote one, its handoff and the tokens the phase used.
 * `ended`: ticked or said done by Claude, so a handoff it wrote goes on to the next phase, not this one (HO4c).
 * `order` counts up over every run, so a session that ran several phases, even of several plans, goes on with its last.
 */
type RanPhase = {
  phase: number;
  session: string;
  handoff?: string;
  tokens?: number | null;
  ended?: true;
  order?: number;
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
  /** The phases that wrote a handoff: its file and the tokens the phase used then. */
  handoffs: { number: number; file: string; tokens: number | null }[];
  error: string | null;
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
  | { file: string; name: string; to: number; tokens: number; outline: HandoffOutline }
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

/** What the plan is called once every phase but `phase`, which just ended, is done; null while another one is left. */
function finished(view: PlanView, phase: number): string | null {
  // A plan that can't be read has no phases, which says nothing about it being done.
  if (!view.phases.some((p) => p.number === phase)) return null;
  return view.phases.every((p) => p.done || p.number === phase) ? (view.title ?? view.file) : null;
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

/** `file` as an open plan; null when it isn't there, isn't a plan, or every phase of it is done. */
async function openPlan(file: string, cwd: string): Promise<OpenPlan | null> {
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
  return {
    file,
    name: plan.title ?? relative(cwd, file),
    phases: plan.phases.length,
    next: { number: next.number, name: next.name },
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
  const handoff = typeof p.handoff === "string" ? { handoff: p.handoff } : {};
  const tokens = typeof p.tokens === "number" ? { tokens: p.tokens } : {};
  const ended = p.ended === true ? { ended: true as const } : {};
  const order = typeof p.order === "number" ? { order: p.order } : {};
  return { phase: p.phase as number, session: p.session, ...handoff, ...tokens, ...ended, ...order };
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
    return { file: run.file, cwd: run.cwd, phases };
  });
}

/** What a session is called: the name you gave it, its work item's, its task's or its folder's. */
const sessionName = (info: SessionInfo) => info.title ?? info.item?.title ?? info.task ?? basename(info.cwd);

/** The first message's line that names a session's phase and asks for its checkboxes and phase_done. */
const phaseMessage = (phase: { number: number; name: string }, file: string) =>
  `Do phase ${phase.number} of ${file}: ${phase.name}. Tick its checkboxes in the file as you finish them, then call phase_done.`;

/** The phase a session is to run after a handoff: its plan file, the run's folder, its number and first message. */
type NextPhase = { file: string; cwd: string; phase: number; message: string };

/** A plan file as last read, and the watcher on its folder: editors often save by replacing the file. */
type Followed = { plan: Plan | null; error: string | null; watcher: FSWatcher | null };

/**
 * A window session's run and the phase it runs; its Claude Code session id comes with its first turn, and `replaced`
 * is the record of that phase it took over (a mid-phase handoff's writer), put back if it is stopped. `joined`: the
 * phase was run in a session that was already open, and `waits` is its message until that goes to Claude,
 * or null once it was deleted from the queue, when the next message to go counts as it. `order` counts up: of two
 * sessions on one phase, the later has it.
 */
type Running = {
  run: PlanRun;
  phase: number;
  order: number;
  claude?: string;
  replaced?: RanPhase;
  joined?: { sent: boolean; waits: string | null };
};

/**
 * Lifecycle of one `(plan file, phase)` in this launch:
 * - `ended`: phase ended via `phase_done` or plan file tick, so mid-phase handoff no longer applies
 * - `ticked`: phase was observed ticked in the plan file (or `phase_done` while already ticked), so no further checks run
 * - `advanced`: post-phase action (`phaseEnd`: ask/auto) has already run for this phase
 */
type PhaseState = { ended: boolean; ticked: boolean; advanced: boolean };

type PlansSessions = Pick<Sessions, "list" | "claudeSession" | "start" | "archive" | "send">;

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
};

/**
 * Owns plan runs (`plans.json`), plan file watchers, phase-end checks and progression, handoffs, and History's past
 * plan list with cached transcript tokens.
 */
export class Plans {
  readonly #deps: PlansDeps;
  readonly #projects: string;
  readonly #check: (cwd: string, transcript: string, yours: readonly Pull[] | null) => Promise<HandoffChecks>;
  #runs: PlanRun[] = [];
  readonly #running = new Map<string, Running>();
  #order = 0;
  readonly #followed = new Map<string, Followed>();
  /** Per-phase lifecycle state in this launch, keyed by `file#phase`. */
  readonly #phases = new Map<string, PhaseState>();
  /** Phases, keyed the same way, whose new session is still starting, so no session is on them yet. */
  readonly #starting = new Set<string>();
  /** Checks of the phase each session last ended, for `phase:get`. */
  readonly #done = new Map<string, PhaseDone>();
  /** Per-session check generation, so an earlier slow check never overwrites a newer one. */
  readonly #checkGen = new Map<string, number>();
  /** Handoff files main wrote since launch, with the folder and Claude Code session each came from. */
  readonly #files = new Map<string, { cwd: string; from: string; item: SessionItem | null }>();
  /** Cached transcript tokens per past Claude Code session, invalidated when the transcript's mtime changes. */
  readonly #tokensCache = new Map<string, { file: string; mtimeMs: number; tokens: number | null }>();
  #saving = Promise.resolve();

  constructor(deps: PlansDeps) {
    this.#deps = deps;
    this.#projects = deps.claudeProjects ?? PROJECTS_ROOT;
    this.#check = deps.check ?? handoffChecks;
  }

  /** Reads the saved runs; call before sessions come back so `sync` finds the phase each one runs. */
  async load(): Promise<void> {
    this.#runs = await readRuns(this.#deps.file);
  }

  /**
   * Run as phases (`plan:run`): starts a new session in the folder on the plan's first phase not done (`docs/plan.md`,
   * else `plan.md`, else the file `pickPlan` asks the user for). Resolves with the session and first message, or null
   * when the user cancels picking a file. `item`: the work item the session is for. With `file` it runs that plan, one
   * `open` lists, and with `file` null the one the user picks. With `session` it starts none: that open session runs
   * the phase in its own folder, on the model and in the mode it has, and the caller sends it the message.
   */
  async run(arg: unknown, item: SessionItem | null = null): Promise<{ id: string; message: string } | null> {
    const { cwd, mode, model, file: asked, session } = isObject(arg) ? arg : {};
    const joined = session === undefined ? null : this.#joinable(session);
    const folder = joined ? joined.cwd : this.#folder(cwd);
    const listed = asked === undefined ? await defaultPlanFile(folder) : asked;
    // The page names the file, so it can only be one of the folder's plans: never any other path on disk.
    if (listed !== null && !(await planFiles(folder)).includes(String(listed)))
      throw new Error("MoonVane runs only a plan it listed or one you pick.");
    const file = listed === null ? await this.#deps.pickPlan(folder) : String(listed);
    if (!file) return null;
    const { phase, message } = await this.#nextPhase(file, folder);
    if (joined) {
      await this.#join(joined.id, file, folder, phase, message);
      return { id: joined.id, message };
    }
    const start = () => this.#sessions().start(folder, modeOf(mode), null, null, modelOf(model), null, item);
    return { id: await this.#runInNew(start, file, folder, phase), message };
  }

  /** The folder's plans with a phase left to do (`plan:open`), its default ones first, then the last changed. */
  async open(cwd: unknown): Promise<OpenPlan[]> {
    if (typeof cwd !== "string") throw new Error("A plan's folder must be a string");
    const folder = this.#deps.folder(cwd);
    const plans = await Promise.all((await planFiles(folder)).map((file) => openPlan(file, folder)));
    return plans.filter((plan) => plan !== null);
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
   * Stop on a phase started on its own (HO4b): archives session `id`, and once archived rolls the run back to how it
   * was before it started, putting back any mid-phase record it took over. A failed archive leaves the run intact.
   */
  async stop(id: unknown): Promise<void> {
    if (typeof id !== "string") throw new Error("A session id must be a string");
    const running = this.#running.get(id);
    if (running?.joined)
      throw new Error("The session had work in it before this phase. Archive it if you want to end all of it.");
    await this.#sessions().archive(id);
    if (!running) return;
    this.#running.delete(id);
    this.#done.delete(id);
    this.#checkGen.delete(id);
    const { run, phase, claude, replaced } = running;
    const own = run.phases.find((p) => p.phase === phase && p.session === claude);
    // Another session has taken the phase since: its record stays the only one.
    if (!own) return;
    run.phases = [...run.phases.filter((p) => p !== own), ...(replaced ? [replaced] : [])];
    await this.#save();
    this.#push(run.file);
  }

  /**
   * Called with the window's sessions after each change, each with its Claude Code session once it has one: saves the
   * session of each phase as it becomes known, finds the run of a session that came back after a restart, and stops
   * following files no session runs any more.
   */
  async sync(sessions: { id: string; claude: string | null }[]): Promise<void> {
    let learned = false;
    for (const { id, claude } of sessions) {
      if (!claude) continue;
      const running = this.#running.get(id);
      if (running) learned = this.#learn(running, claude) || learned;
      else await this.#find(id, claude);
    }
    const givenBack = this.#dropClosed(sessions);
    for (const [file, followed] of this.#followed) {
      if ([...this.#running.values()].some((r) => r.run.file === file)) continue;
      followed.watcher?.close();
      this.#followed.delete(file);
    }
    if (learned || givenBack.length > 0) await this.#save();
    for (const file of givenBack) this.#push(file);
  }

  /** Forgets the sessions that aren't among the open ones; gives the plan files in which one gave a phase back. */
  #dropClosed(open: readonly { id: string }[]): string[] {
    const closed = [...this.#running].filter(([id]) => !open.some((s) => s.id === id));
    for (const [id] of closed) {
      this.#running.delete(id);
      this.#done.delete(id);
      this.#checkGen.delete(id);
    }
    // Once all of them are gone, so none gets a phase back that closed too.
    return closed.flatMap(([, running]) => (this.#giveBack(running) ? [running.run.file] : []));
  }

  /** A host started again (a restart) hears again that its session runs a plan, so it holds the first auto-compact. */
  onHostReady(id: string): void {
    if (this.#view(id)) this.#deps.sessions()?.send(id, { type: "plan" });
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
   * Claude called `phase_done` in a session: its phase ends now unless it was already observed ticked. A phase the
   * file doesn't tick yet re-runs its checks when the file ticks it, while post-phase progression still runs once.
   */
  calledDone(id: string): boolean {
    const running = this.#running.get(id);
    if (!running) {
      this.#deps.log.warn(`session ${id} called phase_done but runs no plan`);
      return false;
    }
    if (running.joined && !running.joined.sent) {
      // Claude hasn't had the phase's message, so what it finished is what it did before.
      this.#deps.log.info(`session ${id} called phase_done for work before phase ${running.phase}`);
      return false;
    }
    if (this.#lost(id, running)) {
      this.#deps.log.info(
        `session ${id} called phase_done for phase ${running.phase}, which another session took over`,
      );
      return false;
    }
    const state = this.#phaseState(running.run.file, running.phase);
    if (state.ticked) return true;
    const plan = this.#followed.get(running.run.file)?.plan;
    if (plan?.phases.find((p) => p.number === running.phase)?.done) state.ticked = true;
    this.#endPhase(id, running, state);
    return true;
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
              .map(async ({ phase, session, handoff }) => ({
                number: phase,
                name: plan?.phases.find((p) => p.number === phase)?.name ?? null,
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
    try {
      return await this.#writeHandoffFrom(id);
    } catch (err) {
      this.#deps.log.error(`writing a handoff from session ${id}`, err);
      throw err;
    }
  }

  /** The handoff sheet's edits over a handoff main wrote (`handoff:save`). */
  async saveHandoff(file: unknown, outline: unknown): Promise<WrittenHandoff> {
    // The page names the file, so it can only be one main wrote: never any other path on disk.
    if (typeof file !== "string" || !this.#files.has(file)) throw new Error("MoonVane saves only handoffs it wrote.");
    return editHandoff(file, outlineOf(outline));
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
    if (!source) {
      const planned = this.#handoffSource(file);
      if (!planned) throw refused;
      return startFromHandoff(sessions, file, planned, modeOf(mode), modelOf(model));
    }
    // Read before the start: a plan file that can't be read leaves the new session outside the run, not unstarted.
    const next = await this.#nextAfter(file, source.from);
    return this.#startOn(next, () => startFromHandoff(sessions, file, source, modeOf(mode), modelOf(model)));
  }

  /** Has the session `start` starts run the phase `next`, with its message after its own; null for no phase. */
  async #startOn(
    next: NextPhase | null,
    start: () => Promise<{ id: string; message: string }>,
  ): Promise<{ id: string; message: string }> {
    if (!next) return start();
    this.#refuseStarting(next.file, next.phase);
    const key = `${next.file}#${next.phase}`;
    this.#starting.add(key);
    try {
      const { id, message } = await start();
      await this.#link(id, next.file, next.cwd, next.phase);
      return { id, message: `${message}\n\n${next.message}` };
    } finally {
      this.#starting.delete(key);
    }
  }

  /** Reads a handoff back (`handoff:read`): only one main wrote, a plan ran, or a session started from. */
  async readHandoff(file: unknown): Promise<WrittenHandoff> {
    // The page names the file, so never any other path.
    if (typeof file !== "string") throw new Error("MoonVane reads only handoffs it wrote or started from.");
    const known =
      this.#files.has(file) ||
      this.#isHandoff(file) ||
      this.#sessions()
        .list()
        .some((s) => s.handoff?.file === file);
    if (!known) throw new Error("MoonVane reads only handoffs it wrote or started from.");
    return { ...readHandoff(await readFile(file, "utf8")), file };
  }

  /** Ask phase N (`handoff:ask`, HO3c): asks a known plan/handoff session `from` a question in a read-only fork of it. */
  async askPhase(from: unknown, question: unknown): Promise<string> {
    if (typeof from !== "string" || !SESSION_ID.test(from))
      throw new Error("Ask phase N needs a Claude Code session id.");
    if (typeof question !== "string") throw new Error("Ask phase N needs a question.");
    if (question.length > MAX_ASK_QUESTION)
      throw new Error(`Ask phase N's question is longer than ${MAX_ASK_QUESTION} characters.`);
    const asked = question.trim();
    if (!asked) throw new Error("Ask phase N needs a question.");
    if (!this.#isKnownSession(from)) throw new Error("MoonVane asks only sessions from a plan run or handoff.");
    // The folder comes from the session's own transcript, never from the page.
    try {
      return await this.#deps.ask(
        askSessionReadRequest({ cwd: sessionCwd(from, this.#projects), sessionId: from, question: asked }),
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
    return {
      file: relative(running.run.cwd, running.run.file),
      path: running.run.file,
      title: followed.plan?.title ?? null,
      phases: (followed.plan?.phases ?? []).map(({ number, name, done }) => ({ number, name, done })),
      current: running.phase,
      handoffs: running.run.phases
        .filter((p) => p.handoff !== undefined)
        .map((p) => ({ number: p.phase, file: p.handoff ?? "", tokens: p.tokens ?? null })),
      error: followed.error,
    };
  }

  async #nextPhase(file: string, cwd: string): Promise<{ phase: number; message: string }> {
    const plan = readPlan(await readFile(file, "utf8"));
    const phase = plan.phases.find((p) => !p.done);
    if (!phase) throw new Error(`Every phase of ${relative(cwd, file)} is done`);
    return { phase: phase.number, message: phaseMessage(phase, relative(cwd, file)) };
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
    const own = plan.phases.find((p) => p.number === ran.phase);
    // A handoff written mid-phase (HO4c) goes on with that phase; one written once it ended goes on to the next not
    // done, even when the ended phase's boxes aren't all ticked yet.
    const isMidPhase = own && !own.done && !ran.ended && !this.#phases.get(`${run.file}#${ran.phase}`)?.ended;
    const phase = isMidPhase ? own : plan.phases.find((p) => p.number > ran.phase && !p.done);
    if (!phase) return null;
    return {
      file: run.file,
      cwd: run.cwd,
      phase: phase.number,
      message: phaseMessage(phase, relative(run.cwd, run.file)),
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
    // Kept from here: another phase can start in the session while Claude writes, and the handoff isn't that one's.
    const running = this.#running.get(id);
    const outline = midPhase(
      await this.#deps.ask(handoffReadRequest({ cwd: info.cwd, sessionId }), handoffReplyOf),
      await this.#openSteps(running),
    );
    const transcript = await readFile(findTranscript(sessionId, this.#projects), "utf8");
    const checks = await this.#check(info.cwd, transcript, this.#deps.yourPulls());
    const written = await saveHandoff(info.cwd, sessionName(info), outline, checks);
    this.#files.set(written.file, { cwd: info.cwd, from: sessionId, item: info.item ?? null });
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
    const ran = running.run.phases.find((p) => p.phase === running.phase && p.session === claude);
    if (!ran) return;
    ran.handoff = file;
    ran.tokens = tokens;
    await this.#save();
    this.#push(running.run.file);
  }

  #isHandoff(file: string): boolean {
    return this.#runs.some((r) => r.phases.some((p) => p.handoff === file));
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

  /** Has open session `id` run `phase`, whatever it did before: the phases it ran keep their records. */
  async #join(id: string, file: string, cwd: string, phase: number, message: string): Promise<void> {
    // Again: the file dialog can stay open while the session stops or is archived.
    this.#joinable(id);
    this.#refuseTaken(id, file, phase);
    const claude = this.#sessions().claudeSession(id);
    // A phase said done but never ticked is still the plan's next: it runs again, so it can end again.
    this.#phases.delete(`${file}#${phase}`);
    // The last phase's checks, shown or still running, aren't this one's.
    this.#checkGen.set(id, (this.#checkGen.get(id) ?? 0) + 1);
    if (this.#done.delete(id)) this.#deps.onPhaseDone(id, null);
    const run = await this.#link(id, file, cwd, phase, {
      joined: { sent: false, waits: message },
      ...(claude === null ? {} : { claude }),
    });
    if (claude === null) return;
    // Its conversation is known already, so no later sync would bring it.
    const { ended: _, ...own } = run.phases.find((p) => p.phase === phase && p.session === claude) ?? {
      phase,
      session: claude,
    };
    this.#record(run, own);
    await this.#save();
  }

  /** Has the session `start` starts run `phase`, and takes it from those that ran it before; resolves with its id. */
  async #runInNew(start: () => Promise<string>, file: string, cwd: string, phase: number): Promise<string> {
    this.#refuseTaken(null, file, phase);
    const key = `${file}#${phase}`;
    this.#starting.add(key);
    try {
      const id = await start();
      // As in `#join`: a phase said done but never ticked runs again, so it can end again.
      this.#phases.delete(key);
      for (const [before, running] of this.#running) {
        if (running.run.file !== file || running.phase !== phase) continue;
        this.#checkGen.set(before, (this.#checkGen.get(before) ?? 0) + 1);
        if (this.#done.delete(before)) this.#deps.onPhaseDone(before, null);
      }
      await this.#link(id, file, cwd, phase);
      return id;
    } finally {
      this.#starting.delete(key);
    }
  }

  /** Throws when a session other than `id` (null for one about to start) still does `phase`. */
  #refuseTaken(id: string | null, file: string, phase: number): void {
    this.#refuseStarting(file, phase);
    const taken = this.#takenBy(id, file, phase);
    if (taken !== null)
      throw new Error(
        `Phase ${phase} already runs in the session "${taken}". Run it there, or archive that one first.`,
      );
  }

  #refuseStarting(file: string, phase: number): void {
    if (this.#starting.has(`${file}#${phase}`)) throw new Error(`A session for phase ${phase} is starting already.`);
  }

  /** The session other than `from` that has the phase after its own, by name; throws while one is starting on it. */
  #hasNext(from: string, { file, phase }: NextPhase): string | null {
    this.#refuseStarting(file, phase);
    return this.#takenBy(from, file, phase);
  }

  /** The session other than `id` that still does `phase`, by name: a second Claude would do it in one folder. */
  #takenBy(id: string | null, file: string, phase: number): string | null {
    const holder = this.#holder(file, phase);
    if (!holder || holder.info.id === id || this.#hasEnded(holder.running)) return null;
    const { info } = holder;
    return info.own && !info.title ? `!${info.own.id} ${info.own.title}` : sessionName(info);
  }

  /** The session that has `phase`: the last to start on it of those that haven't stopped. */
  #holder(file: string, phase: number): { info: SessionInfo; running: Running } | null {
    const on = this.#sessions()
      .list()
      .flatMap((info) => {
        const running = this.#running.get(info.id);
        const stopped = info.state === "stopped" || info.stoppedAt !== undefined;
        return !stopped && running?.run.file === file && running.phase === phase ? [{ info, running }] : [];
      });
    return on.sort((a, b) => b.running.order - a.running.order)[0] ?? null;
  }

  async #link(
    id: string,
    file: string,
    cwd: string,
    phase: number,
    known: Pick<Running, "claude" | "joined"> = {},
  ): Promise<PlanRun> {
    let run = this.#runs.find((r) => r.file === file);
    if (!run) {
      run = { file, cwd, phases: [] };
      this.#runs.push(run);
    }
    this.#running.set(id, { run, phase, order: ++this.#order, ...known });
    const before = this.phasesBefore(id);
    if (before.length > 0) this.#deps.onPhaseLinked(id, before);
    await this.#follow(file);
    // The page may have asked for this session's plan as the session appeared, before it was linked.
    const view = this.#view(id);
    if (view) this.#notifyPlanChanged(id, view);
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
    const { run, phase } = running;
    const record = run.phases.find((p) => p.phase === phase);
    if (record?.session === claude) return false;
    // A session started from a mid-phase handoff has taken this phase over: its writer, still open, leaves it be.
    if (record && running.claude !== undefined && record.session !== running.claude) return false;
    const later = [...this.#running.values()].filter((r) => r.run === run && r.order > running.order);
    if (record && later.some((r) => r.phase === phase && r.claude === record.session)) {
      // Stopped before its first turn, it lost the phase before it was known.
      running.claude = claude;
      return false;
    }
    if (record && running.claude === undefined) running.replaced = record;
    running.claude = claude;
    const ended = this.#phases.get(`${run.file}#${phase}`)?.ended ? { ended: true as const } : {};
    this.#record(run, { phase, session: claude, ...ended });
    return true;
  }

  /**
   * A closed session that had taken a phase over and didn't end it gives the phase's record back to the open session
   * that has it now; true when it did. One that wrote a handoff keeps it: a session started from that goes on in the plan.
   */
  #giveBack(closed: Running): boolean {
    const { run, phase, claude, replaced } = closed;
    const own = this.#ranOf(closed);
    if (claude === undefined || own?.session !== claude || own.handoff !== undefined || this.#hasEnded(closed))
      return false;
    const now = [...this.#running.values()]
      .filter((r) => r.run === run && r.phase === phase)
      .reduce<Running | null>((last, one) => (last && last.order > one.order ? last : one), null);
    if (now?.claude === undefined || now.claude === claude) return false;
    this.#record(run, replaced?.session === now.claude ? replaced : { phase, session: now.claude });
    return true;
  }

  /** Puts `ran` in its run as the last phase started, in place of the phase's record before it. */
  #record(run: PlanRun, ran: RanPhase): void {
    const order = 1 + Math.max(0, ...this.#runs.flatMap((r) => r.phases.map((p) => p.order ?? 0)));
    run.phases = [...run.phases.filter((p) => p.phase !== ran.phase), { ...ran, order }];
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

  /** The run and phase of a session that came back after a launch, found by its Claude Code session. */
  async #find(id: string, claude: string): Promise<void> {
    const last = this.#lastRan(claude);
    if (!last) return;
    const { run, ran } = last;
    this.#running.set(id, { run, phase: ran.phase, order: ++this.#order, claude });
    await this.#follow(run.file);
    this.#push(run.file);
  }

  /**
   * The checkboxes still open in the phase `running` runs, while that phase isn't done: a mid-phase
   * handoff's next steps (HO4c). Null outside a plan, or once the phase ended, ticked or said done by Claude.
   */
  async #openSteps(running: Running | undefined): Promise<string[] | null> {
    if (!running || this.#hasEnded(running)) return null;
    // Read now: a box Claude ticked a moment ago may not have reached the watcher yet.
    const plan = await readFile(running.run.file, "utf8").then(
      readPlan,
      () => this.#followed.get(running.run.file)?.plan,
    );
    const phase = plan?.phases.find((p) => p.number === running.phase);
    return phase && !phase.done ? phase.open : null;
  }

  /** How full a past session's context was at its end, for History's plans; read again only when its transcript changed. */
  async #phaseTokens(sessionId: string): Promise<number | null> {
    const known = this.#tokensCache.get(sessionId);
    const file = known?.file ?? findTranscript(sessionId, this.#projects);
    const { mtimeMs } = await stat(file);
    if (known?.file === file && known.mtimeMs === mtimeMs) return known.tokens;
    const tokens = contextTokens(await readFile(file, "utf8"));
    this.#tokensCache.set(sessionId, { file, mtimeMs, tokens });
    return tokens;
  }

  async #follow(file: string): Promise<void> {
    if (this.#followed.has(file)) return;
    const followed: Followed = { plan: null, error: null, watcher: null };
    this.#followed.set(file, followed);
    try {
      followed.watcher = watch(dirname(file), (_event, name) => {
        if (name !== basename(file)) return;
        const before = this.#followed.get(file)?.plan ?? null;
        void this.#read(file).then(() => this.#edited(file, before));
      });
      followed.watcher.on("error", (err) => this.#deps.onRunError(err));
    } catch (err) {
      // A folder gone since the run started: the strip says so, as for a file that isn't a plan any more.
      followed.error = err instanceof Error ? err.message : String(err);
      return;
    }
    await this.#read(file);
  }

  async #read(file: string): Promise<void> {
    const followed = this.#followed.get(file);
    if (!followed) return;
    try {
      followed.plan = readPlan(await readFile(file, "utf8"));
      followed.error = null;
    } catch (err) {
      followed.error = err instanceof Error ? err.message : String(err);
    }
  }

  /**
   * After an edit: every session on the file sees it, and one whose phase the edit ticked ends that phase; a phase
   * done before, as when a session comes back after a launch, ended then.
   */
  #edited(file: string, before: Plan | null): void {
    this.#push(file);
    const plan = this.#followed.get(file)?.plan;
    const shrank = (plan?.phases.length ?? 0) < (before?.phases.length ?? 0);
    const done = (p: Plan | null | undefined, phase: number) => p?.phases.find((x) => x.number === phase)?.done;
    for (const [id, running] of this.#running) {
      if (running.run.file !== file) continue;
      const state = this.#phaseState(file, running.phase);
      if (plan) this.#replan(id, shrank);
      if (state.ticked || this.#lost(id, running)) continue;
      // Only a phase read as done before is skipped: a half-written file can read without it.
      if (!done(plan, running.phase) || done(before, running.phase) === true) continue;
      state.ticked = true;
      this.#endPhase(id, running, state);
    }
  }

  /**
   * After an edit: a finished plan's card goes back to its phase's once a box is open again or a phase is added, and the
   * last phase's card becomes the plan's once the others are done too. The cards of earlier phases stay their own.
   */
  #replan(id: string, shrank: boolean): void {
    const [done, view] = [this.#done.get(id), this.#view(id)];
    const own = view?.phases.find((p) => p.number === done?.phase);
    if (!done || !view || !own) return;
    const plan = finished(view, done.phase);
    // Said done by Claude without its boxes ticked, a phase counts as done until they are.
    if (done.plan !== null && (plan === null || (done.ticked && !own.done))) {
      const now = { ...done, ticked: own.done, plan: null };
      this.#done.set(id, now);
      this.#deps.onPhaseDone(id, now);
    }
    // A half-written file can read without its later phases.
    if (done.plan !== null || plan === null || !own.done || shrank || own !== view.phases.at(-1)) return;
    // Its checks are from when the phase ended, so they run again.
    void this.#checkPhase(id, done.phase).catch((err: unknown) =>
      this.#deps.log.error(`checking the finished plan of session ${id}`, err),
    );
  }

  /** Marks a phase ended, computes whether it is the last phase right now, and runs checks and next-step concurrently. */
  #endPhase(id: string, running: Running, state: PhaseState): void {
    state.ended = true;
    const ran = this.#ranOf(running);
    if (ran && !ran.ended) {
      ran.ended = true;
      void this.#save();
    }
    const view = this.#view(id);
    // Computed immediately from the live view before any async check runs, so a closed session isn't misread as last.
    const last = !view?.phases.some((p) => p.number > running.phase && !p.done);
    // Checks and next-step progression run concurrently: slow git/PR checks only fill the card and never block go-on.
    void this.#checkPhase(id, running.phase).catch((err: unknown) =>
      this.#deps.log.error(`checking phase ${running.phase} of session ${id}`, err),
    );
    const done = view !== null && finished(view, running.phase) !== null;
    void this.#advanceAfterPhase(id, running, state, { last, done });
  }

  async #checkPhase(id: string, phase: number): Promise<void> {
    const gen = (this.#checkGen.get(id) ?? 0) + 1;
    this.#checkGen.set(id, gen);
    const sessions = this.#deps.sessions();
    const info = sessions?.list().find((s) => s.id === id);
    const claude = info && sessions?.claudeSession(id);
    if (!info || !claude) throw new Error(`Session ${id} has no conversation to check`);
    const transcript = await readFile(findTranscript(claude, this.#projects), "utf8");
    const checks = await this.#check(info.cwd, transcript, this.#deps.yourPulls());
    if (this.#checkGen.get(id) !== gen) return;
    const view = this.#view(id);
    if (!view) return;
    const done: PhaseDone = {
      phase,
      name: view.phases.find((p) => p.number === phase)?.name ?? `Phase ${phase}`,
      plan: finished(view, phase),
      file: basename(view.file),
      ticked: view.phases.find((p) => p.number === phase)?.done ?? false,
      tests: checks.tests,
      uncommitted: checks.uncommitted,
      pull: checks.pull,
      tokens: checks.tokens,
    };
    this.#done.set(id, done);
    this.#deps.onPhaseDone(id, done);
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
        this.#deps.onPhaseNext({ from, step: "taken", phase: next.phase, session });
        return;
      }
      const started = await this.startHandoff(file, null, null);
      this.#deps.onPhaseNext({ from, step: "started", ...started });
    } catch (err) {
      this.#deps.onPhaseNext({
        from,
        step: "failed",
        error: err instanceof Error ? err.message : String(err),
        file,
      });
    }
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

  #phaseState(file: string, phase: number): PhaseState {
    const key = `${file}#${phase}`;
    let state = this.#phases.get(key);
    if (!state) {
      state = { ended: false, ticked: false, advanced: false };
      this.#phases.set(key, state);
    }
    return state;
  }

  /** Whether another session has the phase now: it took it over from a mid-phase handoff's writer, or runs it again. */
  #lost(id: string, running: Running): boolean {
    const holder = this.#holder(running.run.file, running.phase);
    return holder !== null && holder.info.id !== id;
  }

  /** The phase that `running` runs, as saved, once its Claude Code session is known. */
  #ranOf(running: Running): RanPhase | undefined {
    // Until then the plan's record is of the session that ran the phase before.
    if (running.claude === undefined) return undefined;
    return running.run.phases.find((p) => p.phase === running.phase);
  }

  /** Whether the phase `running` runs has ended, in this run or (as plans.json keeps it) an earlier one. */
  #hasEnded(running: Running): boolean {
    return (
      this.#phases.get(`${running.run.file}#${running.phase}`)?.ended === true || this.#ranOf(running)?.ended === true
    );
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
