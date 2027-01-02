// Main's live workspaces and open-sessions persistence (plan M2, plan M8, decision 0026): owns the sidebar's
// workspaces, atomic writes to open-sessions.json, and batched launch restore. No Electron import, so tests run
// against real temp folders.

import { randomUUID } from "node:crypto";
import { sessionItemOf } from "@moonvane/azure-devops";
import type { ReviewPush } from "@moonvane/azure-devops/protocol";
import { SESSION_ID } from "@moonvane/core/history";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { isProviderId } from "@moonvane/core/protocol";
import { allTokens, storedUsage } from "@moonvane/core/stored-usage";
import type { PassedOn } from "../../shared/cards.js";
import { ownReviewsOf } from "../../shared/findings.js";
import { parentsOf, topOf } from "../../shared/parents.js";
import { sentCommentsOf } from "../../shared/sent-comments.js";
import {
  activate,
  counter,
  even,
  fromSaved,
  type Group,
  gather,
  groupsOf,
  move,
  order,
  pin,
  putIn,
  release,
  resize,
  type SavedWorkspace,
  savedWorkspacesOf,
  sync,
  type Target,
  takeOver,
  toSaved,
  ungrouped,
  type Workspace,
} from "../../shared/workspaces.js";
import { modelOf, modeOf, projectFolder } from "../app/shell.js";
import type { HandoffLink } from "../plans/handoffs.js";
import { planDraftOf } from "../plans/saved-plans.js";
import type { OpenSession, ReviewPull, SessionInfo, Sessions, StartsWith } from "../sessions/sessions.js";
import type { LaunchFailure } from "./launch-failures.js";

/**
 * The file: the sessions, your groups, and the sidebar's workspaces naming them by their place in that list (decision 0026).
 * `quitAt` is when MoonVane quit; null while it runs, so also after a crash. `countedOnce` isn't in files from when each
 * restart of a session counted all its tokens again.
 */
type OpenSessions = {
  sessions: OpenSession[];
  groups: Group[];
  workspaces: SavedWorkspace[];
  quitAt: number | null;
  countedOnce: boolean;
};

/** What a launch reads: the file, and why its workspaces were left out, when they were. */
type ReadOpenSessions = OpenSessions & { layoutError: Error | null };

export type WorkspaceStoreDeps = {
  file: string;
  onChange: (workspaces: Workspace[]) => void;
  /** Called with your groups, in their order, before `onChange` puts workspaces in one that is new. */
  onGroups: (groups: Group[]) => void;
  onSaveError: (err: unknown) => void;
  /** Logs what a launch couldn't do, and answers with its id in the log. */
  onError: (what: string, err: unknown) => string;
  /** The open sessions whose phases of a plan come before the one a session runs, which stands for them all; the latest last. */
  phasesBefore: (session: string) => readonly string[];
};

export type RestoreOptions = {
  dir: string | null;
  baseDir: string;
};

export type RestoreResult = {
  failures: Promise<LaunchFailure[]>;
  /** When MoonVane quit last; null when it ended without a quit. */
  quitAt: number | null;
};

/**
 * Owns the live sidebar workspaces, their serialized persistence in `open-sessions.json`, and launch restore.
 * Call `freezeForQuit()` before the sessions stop, so quitting keeps the last open set intact on disk.
 */
export class WorkspaceStore {
  private workspaces: Workspace[] = [];
  private own: Group[] = [];
  private newId = counter();
  private sessions: Sessions | null = null;
  /** The sessions on your own server, which stand beside those here. They aren't saved: the server has them. */
  private elsewhere: readonly SessionInfo[] = [];
  private saving: Promise<void> = Promise.resolve();
  private saveFailed = false;
  private frozen = false;
  private restoring = false;
  /** Whether a launch hasn't found yet which sessions run a plan, so which one stands for its earlier phases isn't known. */
  private waitsForPlans = false;
  /** The session at the top over each that one other than a coordinator started, so that they part once that is archived. */
  private tops: ReadonlyMap<string, string> = new Map();

  constructor(private readonly deps: WorkspaceStoreDeps) {}

  list(): Workspace[] {
    return this.workspaces;
  }

  groups(): Group[] {
    return this.own;
  }

  /** Resolves once every queued save so far has settled. */
  flushed(): Promise<void> {
    return this.saving;
  }

  /** Keeps when MoonVane quits, then freezes persistence, so stopping every session leaves the last open set intact on disk. */
  freezeForQuit(): void {
    // Without a session there is nothing to tell, and the file may be one that couldn't be read.
    if (!this.frozen && this.sessions && this.sessions.list().length > 0) this.save(this.sessions, Date.now());
    this.frozen = true;
  }

  move(sessionId: string, target: Target): void {
    this.mutate(this.gathered(move(this.workspaces, sessionId, target, this.newId)));
  }

  activate(sessionId: string): void {
    this.mutate(activate(this.workspaces, sessionId));
  }

  pin(sessionId: string, on: boolean): void {
    this.mutate(pin(this.workspaces, sessionId, on, this.deps.phasesBefore));
  }

  order(rows: readonly string[]): void {
    this.mutate(order(this.workspaces, rows));
  }

  /** Makes a group called `name`, after the others, with the workspace of `session` in it. Answers with its id. */
  makeGroup(name: string, session: string): string {
    const id = randomUUID();
    const rows = putIn(this.workspaces, session, id, this.deps.phasesBefore);
    this.regroup([...this.own, { id, name }], rows);
    return id;
  }

  renameGroup(id: string, name: string): void {
    this.group(id);
    this.regroup(this.own.map((g) => (g.id === id ? { id, name } : g)));
  }

  /** Takes the group away. The workspaces in it stay, in none. */
  removeGroup(id: string): void {
    this.group(id);
    const rows = this.workspaces.map((row) => (row.group === id ? ungrouped(row) : row));
    this.regroup(
      this.own.filter((g) => g.id !== id),
      rows,
    );
  }

  /** Puts the groups in the order of `ids`; one they leave out, as another window just made it, comes last. */
  orderGroups(ids: readonly string[]): void {
    const place = ({ id }: Group) => (ids.includes(id) ? ids.indexOf(id) : ids.length);
    this.regroup(this.own.toSorted((a, b) => place(a) - place(b)));
  }

  /** Puts the workspace of `session` in the group `id`, or in none. */
  putInGroup(session: string, id: string | null): void {
    if (id !== null) this.group(id);
    this.mutate(putIn(this.workspaces, session, id, this.deps.phasesBefore));
  }

  private group(id: string): Group {
    const group = this.own.find((g) => g.id === id);
    if (!group) throw new Error(`No group ${id}`);
    return group;
  }

  private regroup(groups: Group[], rows = this.workspaces): void {
    this.own = groups;
    this.deps.onGroups(groups);
    this.mutate(rows);
  }

  /** Has `session`, a phase of a plan, stand for the phases `before` it: with their pin and group, and what they started under it. */
  takeOver(before: readonly string[], session: string): void {
    this.mutate(takeOver(this.gathered(this.workspaces), before, session));
  }

  /** A launch has found which of its sessions run a plan: from here each stands in the row of the one that started it. */
  plansFound(): void {
    if (!this.waitsForPlans) return;
    this.waitsForPlans = false;
    if (this.sessions) this.syncSessions(this.sessions);
  }

  resize(split: string, ratio: number): void {
    this.mutate(resize(this.workspaces, split, ratio));
  }

  even(row: string): void {
    this.mutate(even(this.workspaces, row));
  }

  /** Keeps workspaces in step with the sessions on your own server too. Call it once the ones here are back. */
  syncElsewhere(elsewhere: readonly SessionInfo[]): void {
    this.elsewhere = elsewhere;
    if (!this.sessions) return;
    // Without a save: the file has none of these, and it may be one that couldn't be read.
    this.workspaces = this.follow(this.workspaces, this.sessions);
    this.deps.onChange(this.workspaces);
  }

  /** Keeps workspaces in step with `sessions`, notifying listeners and persisting unless frozen or mid-restore. */
  syncSessions(sessions: Sessions): void {
    this.sessions = sessions;
    if (this.restoring) return;
    this.update(sessions, this.follow(this.workspaces, sessions));
  }

  /** `rows` in step with `sessions`. One that another started stands in that one's row, and in its own once that is archived. */
  private follow(rows: readonly Workspace[], sessions: Sessions): Workspace[] {
    const list = [...sessions.list(), ...this.elsewhere];
    const ids = list.map((s) => s.id);
    const parents = parentsOf(list, this.deps.phasesBefore);
    const freed = [...this.tops].filter(([id]) => ids.includes(id) && !parents.has(id));
    const parted = [...new Set(freed.map(([, top]) => top))].reduce(
      (next, top) =>
        release(
          next,
          freed.flatMap(([id, was]) => (was === top ? [id] : [])),
          top,
          ids.filter((id) => this.tops.get(id) !== top),
          this.newId,
        ),
      [...rows],
    );
    return this.gathered(sync(parted, ids, this.newId), list, parents);
  }

  /** `rows` with each session in the row of the one it stands under. */
  private gathered(
    rows: readonly Workspace[],
    list: readonly SessionInfo[] = [...(this.sessions?.list() ?? []), ...this.elsewhere],
    parents = parentsOf(list, this.deps.phasesBefore),
  ): Workspace[] {
    if (this.waitsForPlans) return [...rows];
    const led = new Set(list.flatMap((s) => (s.coordinator ? [s.id] : [])));
    const started = [...parents].filter(([, by]) => !led.has(by));
    this.tops = new Map(started.map(([id]) => [id, topOf(id, parents)]));
    return gather(rows, list, parents, this.newId);
  }

  /**
   * Brings back the sessions open when MoonVane last ran, and starts one in `opts.dir` unless one of those works there.
   * Resolves once they are listed, without waiting for them to be ready. `failures` resolves once every session has
   * started or failed, with why each one that didn't come back failed. Throws before any starts when `opts.dir` isn't a
   * folder.
   */
  async restore(sessions: Sessions, opts: RestoreOptions): Promise<RestoreResult> {
    this.sessions = sessions;
    const cwd = opts.dir ? projectFolder(opts.dir, opts.baseDir) : null;
    const failures: LaunchFailure[] = [];
    const fail = (what: string, err: unknown, session: string | null = null) => {
      const why = err instanceof Error ? err.message : String(err);
      failures.push({ session, what, why, id: this.deps.onError(what, err) });
    };
    const saved = await readOpenSessions(this.deps.file).catch((err: unknown) => {
      fail("Reading the open sessions", err);
      return { sessions: [], groups: [], workspaces: [], quitAt: null, countedOnce: true, layoutError: null };
    });
    const { quitAt } = saved;
    if (saved.layoutError) fail("Reading the workspaces", saved.layoutError);
    if (!saved.countedOnce) saved.sessions = await Promise.all(saved.sessions.map((s) => this.countedOnce(s)));
    // MoonVane quit while the file was read: nothing would stop a session that starts now.
    if (this.frozen) return { failures: Promise.resolve([]), quitAt };
    this.own = saved.groups;
    this.deps.onGroups(this.own);
    this.restoring = true;
    this.waitsForPlans = true;
    let started: { id: string; cwd: string; ready: Promise<string> }[];
    try {
      started = sessions.bringBack(saved.sessions, quitAt === null ? "crash" : "quit");
    } finally {
      this.restoring = false;
    }
    // Saved rows replace the defaults in one update and one write; with none back, nothing is saved so a file that
    // couldn't be read stays as it was until a session starts.
    if (started.length > 0) {
      this.update(
        sessions,
        this.follow(
          fromSaved(
            saved.workspaces,
            started.map((s) => s.id),
            this.newId,
          ),
          sessions,
        ),
      );
    }
    const back = started.map((s) => ({
      ...s,
      back: s.ready.then(
        () => true,
        (err: unknown) => {
          fail(`Resuming the session in ${s.cwd}`, err, s.id);
          return false;
        },
      ),
    }));
    const settled = (...more: Promise<unknown>[]) =>
      Promise.all([...back.map((s) => s.back), ...more]).then(() => failures);
    if (cwd === null) return { failures: settled(), quitAt };
    const start = () => sessions.start(cwd, null).catch((err: unknown) => fail(`Starting a session in ${cwd}`, err));
    // A coordinator there can't work in the folder, and a queued one doesn't yet, so neither opens the launch.
    const works = (s: OpenSession | undefined) => s && !s.coordinator && s.queued === null;
    const there = back.find((s, i) => s.cwd === cwd && works(saved.sessions[i]));
    // Should the one there not come back, the launch folder gets a new session all the same.
    const inDir = there ? there.back.then((ok) => (ok ? undefined : start())) : start();
    return { failures: settled(inDir), quitAt };
  }

  /** A session with no more tokens than Claude Code itself counted in it, where that is known. */
  private async countedOnce(session: OpenSession): Promise<OpenSession> {
    if (session.resume === null || session.tokens === 0) return session;
    try {
      const usage = await storedUsage(session.resume);
      return usage ? { ...session, tokens: Math.min(session.tokens, allTokens(usage.tokens)) } : session;
    } catch (err) {
      this.deps.onError(`Counting the tokens of the session in ${session.cwd} again`, err);
      return session;
    }
  }

  private update(sessions: Sessions, next: Workspace[]): void {
    this.sessions = sessions;
    this.mutate(next);
  }

  private mutate(next: Workspace[]): void {
    this.workspaces = next;
    this.deps.onChange(next);
    if (!this.frozen && this.sessions) this.save(this.sessions);
  }

  private save(sessions: Sessions, quitAt: number | null = null): void {
    const workspaces = toSaved(this.workspaces, sessions.openIds());
    const open: OpenSessions = {
      sessions: sessions.open(),
      groups: this.own,
      workspaces,
      quitAt,
      countedOnce: true,
    };
    this.saving = this.saving
      .then(() => writeOpenSessions(this.deps.file, open))
      .catch((err: unknown) => {
        // Once: it fails the same way on every change, and the sessions themselves still work.
        if (this.saveFailed) return;
        this.saveFailed = true;
        this.deps.onSaveError(err);
      });
  }
}

/**
 * What was saved; none when the file isn't there yet. Throws on a file that isn't one. Workspaces that aren't ones
 * are left out with their error, so the sessions still come back, each in a row of its own.
 */
async function readOpenSessions(file: string): Promise<ReadOpenSessions> {
  const data = await readJsonFile(file);
  if (data === undefined)
    return { sessions: [], groups: [], workspaces: [], quitAt: null, countedOnce: true, layoutError: null };
  // Files written before workspaces (plan M8) are the list alone; each session comes back in a row of its own.
  const {
    sessions,
    groups = [],
    workspaces = [],
    quitAt = null,
    countedOnce = false,
  } = Array.isArray(data)
    ? { sessions: data }
    : typeof data === "object" && data !== null
      ? (data as Record<string, unknown>)
      : {};
  if (!Array.isArray(sessions)) throw new Error(`${file} is not a list of sessions`);
  const list = sessions.map((item: unknown) => openSessionOf(item, file));
  if (list.some((s) => s.startedBy !== null && !list[s.startedBy]?.coordinator))
    throw new Error(`${file}: a session was started by one that is no coordinator`);
  if (list.some((s) => s.queued !== null && (s.startedBy === null || s.brief === null)))
    throw new Error(`${file}: a queued session has no coordinator or no brief`);
  if (quitAt !== null && typeof quitAt !== "number") throw new Error(`${file}: quitAt is not a time`);
  if (typeof countedOnce !== "boolean") throw new Error(`${file}: countedOnce is not true or false`);
  let own: Group[] = [];
  try {
    own = groupsOf(groups, file);
    const saved = savedWorkspacesOf(workspaces, list.length, own, file);
    return { sessions: list, groups: own, workspaces: saved, quitAt, countedOnce, layoutError: null };
  } catch (err) {
    const layoutError = err instanceof Error ? err : new Error(String(err));
    // The groups that could be read stay, though the workspaces that were in them can't.
    return { sessions: list, groups: own, workspaces: [], quitAt, countedOnce, layoutError };
  }
}

/** Replaces what was saved in one step, so a crash mid-write leaves the old file, not half a file. */
async function writeOpenSessions(file: string, open: OpenSessions): Promise<void> {
  await writeJsonAtomic(file, open);
}

/** The work item a session was started from; files written before that was kept have none. */
const fromItemOf = (value: unknown) => (value === null ? null : sessionItemOf(value));

/** Whether a session is marked done, by whom and when; files written before one of these have it not. */
function doneOf(
  done: unknown,
  doneAt: unknown,
  doneByClaude: unknown,
  wasDone: unknown,
  file: string,
): Pick<OpenSession, "done" | "doneAt" | "doneByClaude" | "wasDone"> {
  if (typeof done !== "boolean") throw new Error(`${file}: a session's done is not true or false`);
  if (doneAt !== null && typeof doneAt !== "number") throw new Error(`${file}: a session's doneAt is not a time`);
  if (doneByClaude !== null && typeof doneByClaude !== "number")
    throw new Error(`${file}: a session's doneByClaude is not a time`);
  if (typeof wasDone !== "boolean") throw new Error(`${file}: a session's wasDone is not true or false`);
  return { done, doneAt, doneByClaude, wasDone };
}

function textOf(value: unknown, problem: string, file: string): string | null {
  if (value !== null && typeof value !== "string") throw new Error(`${file}: a session's ${problem}`);
  return value;
}

function openSessionOf(item: unknown, file: string): OpenSession {
  const {
    cwd,
    provider,
    resume,
    mode,
    model = null,
    title = null,
    handoff = null,
    done = false,
    doneAt = null,
    doneByClaude = null,
    wasDone = false,
    readOnly = false,
    pull = null,
    own = null,
    head = null,
    push = null,
    item: from = null,
    coordinator = null,
    folders = [],
    schedule,
    skill,
    makes,
    comments,
    reviews,
    startedBy = null,
    startedIn = null,
    brief = null,
    firstMessage = null,
    activeAt = null,
    begunAt = null,
    queued = null,
    turns = 0,
    tokens = 0,
    wakes = 0,
    link = null,
    lookedAt = null,
    passedOn = null,
    cut = false,
    cutBeside = false,
    checkout,
    clean,
    workLink,
    plan,
    pictures,
    pushUntold,
    trusted,
  } = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {};
  if (typeof cwd !== "string" || cwd === "") throw new Error(`${file}: a session has no folder`);
  if (resume !== null && !(typeof resume === "string" && SESSION_ID.test(resume))) {
    throw new Error(`${file}: "${String(resume)}" is not a session id`);
  }
  // Files written before read-only sessions have neither; core's marks still say which past ones are.
  if (typeof readOnly !== "boolean") throw new Error(`${file}: a session's readOnly is not true or false`);
  if (activeAt !== null && typeof activeAt !== "number") throw new Error(`${file}: a session's activeAt is not a time`);
  if (pull !== null && !readOnly) throw new Error(`${file}: a review session is not read-only`);
  if (typeof cut !== "boolean" && cut !== "quit" && cut !== "crash")
    throw new Error(`${file}: a session's cut is not true, false, quit or crash`);
  if (typeof cutBeside !== "boolean") throw new Error(`${file}: a session's cutBeside is not true or false`);
  // Files written before the model picker have no model.
  return {
    cwd,
    ...providerIn(provider, file),
    resume,
    mode: modeOf(mode),
    model: modelOf(model),
    // Files written before Rename have no title.
    title: textOf(title, "title is not text", file),
    handoff: linkOf(handoff, file),
    ...doneOf(done, doneAt, doneByClaude, wasDone, file),
    readOnly,
    pull: pullOf(pull, file),
    own: pullOf(own, file),
    // Files written before pushes reached a review have no head and no push.
    head: textOf(head, "head is not a commit", file),
    push: pushOf(push, file),
    item: fromItemOf(from),
    coordinator: startsWithOf(coordinator, file),
    // Files written before a coordinator could work in several repositories have neither.
    folders: textsIn(folders, "folders are not a list of folders", file),
    ...scheduleIn(schedule, file),
    ...skillIn(skill, file),
    ...makesIn(makes, file),
    ...commentsIn(comments, file),
    ...reviewsIn(reviews, file),
    startedBy: placeOf(startedBy, file),
    startedIn: textOf(startedIn, "startedIn is not a folder", file),
    // Files written before a coordinator could start sessions have no brief.
    brief: textOf(brief, "brief is not text", file),
    // Files written before main sent a session's first message have none.
    firstMessage: textOf(firstMessage, "firstMessage is not text", file),
    activeAt,
    ...ranOf(begunAt, turns, tokens, wakes, file),
    // Files written before sessions waited in a queue have none that do.
    queued: textOf(queued, "queued is not a branch", file),
    // Files written before a coordinator's links kept across launches have none.
    link: textOf(link, "link is not text", file),
    lookedAt: lookedAtOf(lookedAt, file),
    passedOn: passedOnOf(passedOn, file),
    cut,
    cutBeside,
    ...checkoutIn(checkout, file),
    ...cleanIn(clean, file),
    ...workLinkIn(workLink, file),
    ...planIn(plan, file),
    ...picturesIn(pictures, file),
    ...pushUntoldIn(pushUntold, file),
    ...trustedIn(trusted, file),
  };
}

/** Which provider runs the session; absent or `"claude"` defaults to Claude. */
function providerIn(provider: unknown, file: string): Pick<OpenSession, "provider"> {
  if (provider === undefined || provider === "claude") return {};
  if (!isProviderId(provider)) throw new Error(`${file}: a session's provider is not known`);
  return { provider };
}

function workLinkIn(workLink: unknown, file: string): Pick<OpenSession, "workLink"> {
  if (workLink === undefined) return {};
  if (typeof workLink !== "string") throw new Error(`${file}: a session's workLink is not a link`);
  return { workLink };
}

/** The checkout a session's worktree was made from; none for any other folder, and in files from before it was kept. */
function checkoutIn(checkout: unknown, file: string): Pick<OpenSession, "checkout"> {
  if (checkout === undefined) return {};
  if (typeof checkout !== "string") throw new Error(`${file}: a session's checkout is not a folder`);
  return { checkout };
}

/** The branch of a session's folder with nothing uncommitted; not there when something was, and in files from before that was kept. */
function cleanIn(clean: unknown, file: string): Pick<OpenSession, "clean"> {
  if (clean === undefined) return {};
  if (typeof clean !== "string") throw new Error(`${file}: a session's clean is not a branch`);
  return { clean };
}

/** The schedule that started a session; not there for most. */
function scheduleIn(schedule: unknown, file: string): Pick<OpenSession, "schedule"> {
  if (schedule === undefined) return {};
  if (typeof schedule !== "string") throw new Error(`${file}: a session's schedule is not one`);
  return { schedule };
}

/** The template draft a session makes; not there for most. */
function makesIn(makes: unknown, file: string): Pick<OpenSession, "makes"> {
  if (makes === undefined) return {};
  if (typeof makes !== "string") throw new Error(`${file}: a session's template draft is not one`);
  return { makes };
}

/** The review skill a session was started with; not there for most. */
function skillIn(skill: unknown, file: string): Pick<OpenSession, "skill"> {
  if (skill === undefined) return {};
  const {
    name,
    pull = null,
    of,
    at,
  } = typeof skill === "object" && skill !== null ? (skill as Record<string, unknown>) : {};
  const its = pullOf(pull, file);
  if (typeof name === "string" && its) return { skill: { name, pull: its } };
  // One saved before `at` was kept has none.
  if (typeof name === "string" && typeof of === "string" && (at === undefined || typeof at === "number"))
    return { skill: { name, of, ...(at !== undefined && { at }) } };
  throw new Error(`${file}: a session's review skill is not one`);
}

/** What you asked for changes with in a session's Review; not there for most. */
function commentsIn(comments: unknown, file: string): Pick<OpenSession, "comments"> {
  if (comments === undefined) return {};
  const whole = sentCommentsOf(comments);
  if (!whole) throw new Error(`${file}: the comments of a session's review are not ones`);
  return { comments: whole };
}

/** What review skills found in a session's changes; not there for most. */
function reviewsIn(reviews: unknown, file: string): Pick<OpenSession, "reviews"> {
  if (reviews === undefined) return {};
  const whole = ownReviewsOf(reviews);
  if (!whole) throw new Error(`${file}: what a review found in a session's changes isn't whole`);
  return { reviews: whole };
}

/** The commit a session has yet to hear that its branch was pushed up to; not there for most. */
function pushUntoldIn(pushUntold: unknown, file: string): Pick<OpenSession, "pushUntold"> {
  if (pushUntold === undefined) return {};
  if (typeof pushUntold !== "string") throw new Error(`${file}: a session's pushUntold is not a commit`);
  return { pushUntold };
}

/** The settings you trusted in a session; none for most, and in files from before that was kept. */
function trustedIn(trusted: unknown, file: string): Pick<OpenSession, "trusted"> {
  if (trusted === undefined) return {};
  if (typeof trusted !== "string" && trusted !== false)
    throw new Error(`${file}: a session's trusted is not a fingerprint`);
  return { trusted };
}

/** The plan a session is to run from its first phase; not there for most. */
function planIn(plan: unknown, file: string): Pick<OpenSession, "plan"> {
  if (plan === undefined) return {};
  const { draft, commits, file: saved } = isObject(plan) ? plan : {};
  if (typeof commits !== "boolean" || (saved !== undefined && typeof saved !== "string"))
    throw new Error(`${file}: a session's plan is not one`);
  return { plan: { draft: planDraftOf(draft), commits, ...(saved !== undefined && { file: saved }) } };
}

/** The pictures a session's brief comes with; none for most, and in files from before a brief could. */
const picturesIn = (pictures: unknown, file: string): Pick<OpenSession, "pictures"> =>
  pictures === undefined ? {} : { pictures: textsIn(pictures, "pictures are not a list of files", file) };

/** When a coordinator started a session, and what it ran and how often it was woken; files from before that have none. */
function ranOf(
  begunAt: unknown,
  turns: unknown,
  tokens: unknown,
  wakes: unknown,
  file: string,
): Pick<OpenSession, "begunAt" | "turns" | "tokens" | "wakes"> {
  if (begunAt !== null && typeof begunAt !== "number") throw new Error(`${file}: a session's begunAt is not a time`);
  if (typeof turns !== "number") throw new Error(`${file}: a session's turns is not a number`);
  if (typeof tokens !== "number") throw new Error(`${file}: a session's tokens is not a number`);
  if (typeof wakes !== "number") throw new Error(`${file}: a session's wakes is not a number`);
  return { begunAt, turns, tokens, wakes };
}

/** When you last looked at a coordinator's conversation; files written before that was kept have none. */
function lookedAtOf(value: unknown, file: string): number | null {
  if (value !== null && typeof value !== "number") throw new Error(`${file}: a session's lookedAt is not a time`);
  return value;
}

/** The question a session's coordinator passed on; files written before it could, and every other session, have none. */
function passedOnOf(value: unknown, file: string): PassedOn | null {
  if (value === null) return null;
  const { question, why, rule } = isObject(value) ? value : {};
  if (typeof question !== "string" || typeof why !== "string" || (rule !== null && typeof rule !== "string"))
    throw new Error(`${file}: a session's passedOn is not a question that was passed on`);
  return { question, why, rule };
}

/** What a coordinator's sessions start with; files written before coordinators, and every other session, have none. */
function startsWithOf(value: unknown, file: string): StartsWith | null {
  if (value === null) return null;
  if (!isObject(value)) throw new Error(`${file}: a session's coordinator is not one`);
  return { mode: modeOf(value.mode), model: modelOf(value.model) };
}

function textsIn(value: unknown, problem: string, file: string): string[] {
  if (!Array.isArray(value) || !value.every((one) => typeof one === "string"))
    throw new Error(`${file}: a session's ${problem}`);
  return value;
}

/** The place in the list of the coordinator that started a session; files written before that was kept have none. */
function placeOf(value: unknown, file: string): number | null {
  if (value !== null && !Number.isInteger(value)) throw new Error(`${file}: a session's startedBy is not a place`);
  return value as number | null;
}

/** The pull request a session reviews (decision 0050), or your own it works on (decision 0054); null for neither. */
function pullOf(value: unknown, file: string): ReviewPull | null {
  if (value === null) return null;
  const {
    organization,
    repositoryId,
    id,
    title,
    repository,
    source,
    me = null,
    project = null,
  } = typeof value === "object" ? (value as Record<string, unknown>) : ({} as Record<string, unknown>);
  if (
    typeof organization !== "string" ||
    typeof repositoryId !== "string" ||
    !Number.isInteger(id) ||
    typeof title !== "string" ||
    typeof repository !== "string" ||
    typeof source !== "string"
  ) {
    throw new Error(`${file}: a session's pull request is not one`);
  }
  // Files written before drafts could go to a pull request that no longer asks you don't say who you were on it, and
  // those from before the list could group by project not where its repository is.
  const you = textOf(me, "pull request has an account that is not text", file);
  const where = textOf(project, "pull request has a project that is not text", file);
  return {
    organization,
    ...(where === null ? {} : { project: where }),
    repositoryId,
    id: id as number,
    title,
    repository,
    source,
    ...(you === null ? {} : { me: you }),
  };
}

/** The push that waits for you to open a review session; null for none. */
function pushOf(value: unknown, file: string): ReviewPush | null {
  if (value === null) return null;
  const { iteration, answered, threads, by = null, at = null } = isObject(value) ? value : {};
  if (
    typeof iteration !== "number" ||
    typeof threads !== "number" ||
    (answered !== null && typeof answered !== "number") ||
    (by !== null && typeof by !== "string") ||
    (at !== null && typeof at !== "string")
  ) {
    throw new Error(`${file}: a session's push is not one`);
  }
  return { iteration, answered, threads, by, at };
}

/** A session's handoff link; files written before handoffs (HO1d) have none. */
function linkOf(value: unknown, file: string): HandoffLink | null {
  if (value === null) return null;
  const {
    file: path,
    phase,
    tokens,
    from,
    at,
    of,
  } = typeof value === "object" ? (value as Record<string, unknown>) : ({} as Record<string, unknown>);
  const count = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;
  if (
    typeof path !== "string" ||
    (phase !== null && !count(phase)) ||
    !count(tokens) ||
    !count(at) ||
    typeof from !== "string" ||
    (of !== undefined && typeof of !== "string")
  ) {
    throw new Error(`${file}: a session's handoff is not one`);
  }
  return { file: path, phase, tokens, from, at, ...(of !== undefined && { of }) };
}
