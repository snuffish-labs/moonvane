// Plan runs (plan M4, HO2b): a plan file run one phase per session. Main keeps which Claude Code session ran which
// phase in plans.json in the profile, and re-reads the plan file when it changes. No Electron import, so tests use
// real files.

import { type FSWatcher, watch } from "node:fs";
import { access, readFile } from "node:fs/promises";
import { basename, dirname, join, relative } from "node:path";
import type { Pull } from "@kladler/azure-devops/protocol";
import { findTranscript } from "@kladler/core/cwd";
import { type HandoffOutline, readHandoff } from "@kladler/core/handoff";
import { SESSION_ID } from "@kladler/core/history";
import { isObject, readJsonFile, writeJsonAtomic } from "@kladler/core/json-file";
import { type Plan, readPlan } from "@kladler/core/plan";
import { handoffChecks } from "./handoffs.js";
import type { PhaseDone } from "./phase-checks.js";
import type { Sessions } from "./sessions.js";
import { modelOf, modeOf } from "./shell.js";

/** A run as saved: the plan file, the folder its sessions run in, and the Claude Code session of each phase so far. */
type PlanRun = { file: string; cwd: string; phases: RanPhase[] };
/** A phase that ran: its Claude Code session, and once it wrote one, its handoff and the tokens the phase used. */
/** `ended`: ticked or said done by Claude, so a handoff it wrote goes on to the next phase, not this one (HO4c). */
type RanPhase = { phase: number; session: string; handoff?: string; tokens?: number | null; ended?: true };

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
 * transcript doesn't say, and `tokensError` says why when it can't be read. `phases` counts the plan's phases; `error` says why the plan file can't be read now, and
 * the phases that ran then have no names.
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
    // About four characters a token, as the handoff sheet counts.
    return { file, name, to, tokens: Math.round(text.length / 4), outline };
  } catch (err) {
    return { file, name, error: err instanceof Error ? err.message : String(err) };
  }
}

/** The plan files a run picks without asking, in the order it looks for them. */
const DEFAULT_PLANS = [join("docs", "plan.md"), "plan.md"];

/** The plan file to run in `cwd` without asking: `docs/plan.md`, else `plan.md`; null when neither is there. */
export async function defaultPlanFile(cwd: string): Promise<string | null> {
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

async function readRuns(file: string): Promise<PlanRun[]> {
  const data = await readJsonFile(file);
  if (data === undefined) return [];
  if (!Array.isArray(data)) throw new Error(`${file} is not a list of plan runs`);
  return data.map((run: unknown) => {
    if (!isObject(run) || typeof run.file !== "string" || typeof run.cwd !== "string" || !Array.isArray(run.phases))
      throw new Error(`${file}: a plan run has no plan file, folder or phases`);
    const phases = run.phases.map((p: unknown) => {
      if (!isObject(p) || !Number.isInteger(p.phase) || typeof p.session !== "string" || !SESSION_ID.test(p.session))
        throw new Error(`${file}: a phase of ${run.file} has no number or session`);
      const handoff = typeof p.handoff === "string" ? { handoff: p.handoff } : {};
      const tokens = typeof p.tokens === "number" ? { tokens: p.tokens } : {};
      const ended = p.ended === true ? { ended: true as const } : {};
      return { phase: p.phase as number, session: p.session, ...handoff, ...tokens, ...ended };
    });
    return { file: run.file, cwd: run.cwd, phases };
  });
}

/** The first message's line that names a session's phase and asks for its checkboxes and phase_done. */
const phaseMessage = (phase: { number: number; name: string }, file: string) =>
  `Do phase ${phase.number} of ${file}: ${phase.name}. Tick its checkboxes in the file as you finish them, then call phase_done.`;

/** A plan file as last read, and the watcher on its folder: editors often save by replacing the file. */
type Followed = { plan: Plan | null; error: string | null; watcher: FSWatcher | null };

/**
 * A window session's run and the phase it runs; its Claude Code session id comes with its first turn, and `replaced`
 * is the record of that phase it took over (a mid-phase handoff's writer), put back if it is stopped.
 */
type Running = { run: PlanRun; phase: number; claude?: string; replaced?: RanPhase };

export class PlanRuns {
  readonly #file: string;
  readonly #changed: (id: string, view: PlanView) => void;
  readonly #failed: (err: unknown) => void;
  readonly #done: (id: string, phase: number) => void;
  /** The phases whose end was told, as `file#phase`, so an edit after the tick doesn't tell it again. */
  readonly #told = new Set<string>();
  /** Phases ended in this run, as `file#phase`, also before their session is known and saved with them. */
  readonly #ended = new Set<string>();
  #runs: PlanRun[] = [];
  readonly #running = new Map<string, Running>();
  readonly #followed = new Map<string, Followed>();
  #saving = Promise.resolve();

  /**
   * `file` is plans.json; `changed` gets a session's view after its plan file changed; `failed` gets a save that
   * failed or a watcher that stopped; `done` gets a session whose phase the file now ticks, once per phase.
   */
  constructor(
    file: string,
    changed: (id: string, view: PlanView) => void,
    failed: (err: unknown) => void,
    done: (id: string, phase: number) => void,
  ) {
    this.#file = file;
    this.#changed = changed;
    this.#failed = failed;
    this.#done = done;
  }

  /** Reads the saved runs; before the sessions come back, so `sync` finds the phase each one runs. */
  async load(): Promise<void> {
    this.#runs = await readRuns(this.#file);
  }

  /**
   * The phase of `file` to run next, its first not done, and the first message that asks a session to do it. Throws
   * when the file is not a plan or every phase is done.
   */
  async next(file: string, cwd: string): Promise<{ phase: number; message: string }> {
    const plan = readPlan(await readFile(file, "utf8"));
    const phase = plan.phases.find((p) => !p.done);
    if (!phase) throw new Error(`Every phase of ${relative(cwd, file)} is done`);
    return { phase: phase.number, message: phaseMessage(phase, relative(cwd, file)) };
  }

  /**
   * The phase a session started from the handoff Claude Code session `from` wrote goes on with: when `from` ran a
   * phase of a plan, the first phase after it not done, with its first message's line. Null otherwise. Throws when
   * the plan file can't be read.
   */
  async after(from: string): Promise<{ file: string; cwd: string; phase: number; message: string } | null> {
    const run = this.#runs.find((r) => r.phases.some((p) => p.session === from));
    const ran = run?.phases.find((p) => p.session === from)?.phase;
    if (!run || ran === undefined) return null;
    const plan = this.#followed.get(run.file)?.plan ?? readPlan(await readFile(run.file, "utf8"));
    const own = plan.phases.find((p) => p.number === ran);
    // A handoff written mid-phase (HO4c) goes on with that phase; one written once it ended goes on to the next not
    // done, even when the ended phase's boxes aren't all ticked yet.
    const midPhase =
      own && !own.done && !run.phases.find((p) => p.session === from)?.ended && !this.#ended.has(`${run.file}#${ran}`);
    const phase = midPhase ? own : plan.phases.find((p) => p.number > ran && !p.done);
    if (!phase) return null;
    return {
      file: run.file,
      cwd: run.cwd,
      phase: phase.number,
      message: phaseMessage(phase, relative(run.cwd, run.file)),
    };
  }

  /**
   * Session `id`, Claude Code session `claude`, wrote a handoff: kept on the phase it runs, with the tokens it used, for
   * the Plan pane. Nothing for a session that runs no plan.
   */
  async handedOff(id: string, claude: string, file: string, tokens: number | null): Promise<void> {
    const running = this.#running.get(id);
    if (!running) return;
    this.#learn(running, claude);
    const ran = running.run.phases.find((p) => p.phase === running.phase && p.session === claude);
    if (!ran) return;
    ran.handoff = file;
    ran.tokens = tokens;
    await this.#save();
    this.#push(running.run.file);
  }

  /** True for a handoff a phase of a saved run wrote: the page may read it back. */
  isHandoff(file: string): boolean {
    return this.#runs.some((r) => r.phases.some((p) => p.handoff === file));
  }

  /** The folder and Claude Code session of the phase that wrote handoff `file`, for Start again in History. */
  handoffSource(file: string): { cwd: string; from: string } | null {
    for (const run of this.#runs) {
      const phase = run.phases.find((p) => p.handoff === file);
      if (phase) return { cwd: run.cwd, from: phase.session };
    }
    return null;
  }

  /** Records that window session `id` runs `phase` of `file`, going on with `file`'s run when there is one. */
  async link(id: string, file: string, cwd: string, phase: number): Promise<void> {
    let run = this.#runs.find((r) => r.file === file);
    if (!run) {
      run = { file, cwd, phases: [] };
      this.#runs.push(run);
    }
    this.#running.set(id, { run, phase });
    await this.#follow(file);
    // The page may have asked for this session's plan as the session appeared, before it was linked.
    const view = this.view(id);
    if (view) this.#changed(id, view);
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
    for (const id of this.#running.keys()) if (!sessions.some((s) => s.id === id)) this.#running.delete(id);
    for (const [file, followed] of this.#followed) {
      if ([...this.#running.values()].some((r) => r.run.file === file)) continue;
      followed.watcher?.close();
      this.#followed.delete(file);
    }
    if (learned) await this.#save();
  }

  /**
   * Stop on a phase started on its own (HO4b): once `end` has ended session `id`, it no longer runs its phase, so the
   * run goes back to how it was before it started, with the record it took over put back. A failed `end` leaves the
   * run as it was. Nothing more for a session that runs no plan.
   */
  async stop(id: string, end: () => Promise<void>): Promise<void> {
    const running = this.#running.get(id);
    await end();
    if (!running) return;
    this.#running.delete(id);
    const { run, phase, claude, replaced } = running;
    if (!claude) return;
    run.phases = [
      ...run.phases.filter((p) => !(p.phase === phase && p.session === claude)),
      ...(replaced ? [replaced] : []),
    ];
    await this.#save();
    this.#push(run.file);
  }

  /** Notes the Claude Code session that runs a phase; true when it is new. */
  #learn(running: Running, claude: string): boolean {
    const { run, phase } = running;
    const record = run.phases.find((p) => p.phase === phase);
    if (record?.session === claude) return false;
    // A session started from a mid-phase handoff has taken this phase over: its writer, still open, leaves it be.
    if (record && running.claude !== undefined && record.session !== running.claude) return false;
    if (record && running.claude === undefined) running.replaced = record;
    running.claude = claude;
    run.phases = [...run.phases.filter((p) => p.phase !== phase), { phase, session: claude }];
    return true;
  }

  /** The run and phase of a session that came back after a launch, found by its Claude Code session. */
  async #find(id: string, claude: string): Promise<void> {
    const run = this.#runs.find((r) => r.phases.some((p) => p.session === claude));
    const phase = run?.phases.find((p) => p.session === claude)?.phase;
    if (!run || phase === undefined) return;
    this.#running.set(id, { run, phase });
    await this.#follow(run.file);
    this.#push(run.file);
  }

  /**
   * Every saved run, the last started first, as History lists it; `tokens` reads a Claude Code session's context at
   * its end, and a session it can't read leaves its run listed, saying why.
   */
  async past(tokens: (session: string) => Promise<number | null>): Promise<PastPlan[]> {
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
                ...(await tokens(session).then(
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

  /**
   * Claude called phase_done in a session: its phase is told now, unless it was told already. A phase the file doesn't
   * tick yet is told again when the file ticks it, so the card's checks catch up. False when the session runs no plan.
   */
  calledDone(id: string): boolean {
    const running = this.#running.get(id);
    if (!running) return false;
    const key = `${running.run.file}#${running.phase}`;
    if (this.#told.has(key)) return true;
    const plan = this.#followed.get(running.run.file)?.plan;
    if (plan?.phases.find((p) => p.number === running.phase)?.done) this.#told.add(key);
    this.#end(running);
    this.#done(id, running.phase);
    return true;
  }

  /**
   * The checkboxes still open in the phase window session `id` runs, while that phase isn't done: a mid-phase
   * handoff's next steps (HO4c). Null outside a plan, or once the phase ended, ticked or said done by Claude. A plan
   * file that can't be read now gives the steps as the strip last read them.
   */
  async openSteps(id: string): Promise<string[] | null> {
    const running = this.#running.get(id);
    if (!running || this.#hasEnded(running)) return null;
    // Read now: a box Claude ticked a moment ago may not have reached the watcher yet.
    const plan = await readFile(running.run.file, "utf8").then(
      readPlan,
      () => this.#followed.get(running.run.file)?.plan,
    );
    const phase = plan?.phases.find((p) => p.number === running.phase);
    return phase && !phase.done ? phase.open : null;
  }

  /** What window session `id`'s plan strip shows; null when it runs no phase of a plan. */
  view(id: string): PlanView | null {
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
      followed.watcher.on("error", (err) => this.#failed(err));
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
   * After an edit: every session on the file sees it, and one whose phase the edit ticked is told so; a phase done
   * before, as when a session comes back after a launch, was told then.
   */
  #edited(file: string, before: Plan | null): void {
    this.#push(file);
    const plan = this.#followed.get(file)?.plan;
    const done = (p: Plan | null | undefined, phase: number) => p?.phases.find((x) => x.number === phase)?.done;
    for (const [id, running] of this.#running) {
      const key = `${file}#${running.phase}`;
      if (running.run.file !== file || this.#told.has(key)) continue;
      // Only a phase read as done before is skipped: a half-written file can read without it.
      if (!done(plan, running.phase) || done(before, running.phase) === true) continue;
      this.#told.add(key);
      this.#end(running);
      this.#done(id, running.phase);
    }
  }

  #push(file: string): void {
    for (const [id, running] of this.#running) {
      const view = running.run.file === file ? this.view(id) : null;
      if (view) this.#changed(id, view);
    }
  }

  /** One write at a time, each in one rename, so an older list never lands after a newer one. */
  /** The phase that `running` runs, as saved, once its Claude Code session is known. */
  #ranOf(running: Running): RanPhase | undefined {
    return running.run.phases.find((p) => p.phase === running.phase);
  }

  /** Whether the phase `running` runs has ended, in this run or (as plans.json keeps it) an earlier one. */
  #hasEnded(running: Running): boolean {
    return this.#ended.has(`${running.run.file}#${running.phase}`) || this.#ranOf(running)?.ended === true;
  }

  /** Marks the phase `running` runs as ended, and in plans.json once its session is known, for the next launch. */
  #end(running: Running): void {
    this.#ended.add(`${running.run.file}#${running.phase}`);
    const ran = this.#ranOf(running);
    if (!ran || ran.ended) return;
    ran.ended = true;
    void this.#save();
  }

  #save(): Promise<void> {
    const runs = this.#runs.filter((r) => r.phases.length > 0);
    this.#saving = this.#saving
      .then(async () => {
        await writeJsonAtomic(this.#file, runs);
      })
      .catch(this.#failed);
    return this.#saving;
  }
}

/**
 * Run as phases (`plan:run`): a new session in the page's folder runs the plan's first phase not done. The plan file
 * is the folder's default one, else the one `pick` asks the user for. Resolves with the session and the first message
 * the page sends it, or null when the user cancels picking a plan file.
 */
export async function runPlan(
  arg: unknown,
  deps: {
    sessions: Pick<Sessions, "start">;
    plans: Pick<PlanRuns, "next" | "link">;
    pick(folder: string): Promise<string | null>;
    /** The folder the page sent, checked: one main handed out (`KnownFolders`). */
    folder(cwd: string): string;
  },
): Promise<{ id: string; message: string } | null> {
  const { cwd, mode, model } = isObject(arg) ? arg : {};
  if (typeof cwd !== "string") throw new Error("A plan run's folder must be a string");
  const folder = deps.folder(cwd);
  const file = (await defaultPlanFile(folder)) ?? (await deps.pick(folder));
  if (!file) return null;
  const { phase, message } = await deps.plans.next(file, folder);
  const id = await deps.sessions.start(folder, modeOf(mode), null, null, modelOf(model));
  await deps.plans.link(id, file, folder, phase);
  return { id, message };
}

/** Klådler's checks of each session's phase that ended, kept for its Phase done card (`phase:get`). */
export class PhasesDone {
  private done = new Map<string, PhaseDone>();

  constructor(
    private deps: {
      /** A session's folder and Claude Code session; null for one that is gone or has no conversation. */
      session(id: string): { cwd: string; claude: string } | null;
      plans: Pick<PlanRuns, "view">;
      /** The user's own pull requests in Azure DevOps; null while signed out. */
      yourPulls(): readonly Pull[] | null;
      /** Pushes a phase's checks to the page (`phase:done`). */
      send(id: string, done: PhaseDone): void;
    },
  ) {}

  /** Checks the phase `phase` that session `id` ended, keeps it, and pushes it to the page. */
  async check(id: string, phase: number): Promise<void> {
    const session = this.deps.session(id);
    if (!session) throw new Error(`Session ${id} has no conversation to check`);
    const transcript = await readFile(findTranscript(session.claude), "utf8");
    const checks = await handoffChecks(session.cwd, transcript, this.deps.yourPulls());
    const view = this.deps.plans.view(id);
    if (!view) throw new Error(`Session ${id} runs no plan`);
    const done: PhaseDone = {
      phase,
      name: view.phases.find((p) => p.number === phase)?.name ?? `Phase ${phase}`,
      file: basename(view.file),
      ticked: view.phases.find((p) => p.number === phase)?.done ?? false,
      tests: checks.tests,
      uncommitted: checks.uncommitted,
      pull: checks.pull,
      tokens: checks.tokens,
    };
    this.done.set(id, done);
    this.deps.send(id, done);
  }

  /** The checks of the phase session `id` last ended, for the page; null when none ended yet. */
  get(id: unknown): PhaseDone | null {
    if (typeof id !== "string") throw new Error("Klådler got a phase request it can't read.");
    return this.done.get(id) ?? null;
  }
}
