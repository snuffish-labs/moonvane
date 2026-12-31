// Whether sessions that work in one repository, each in a checkout of its own, would conflict if their folders were
// merged now, with each other or with the branch they land on as last fetched, for their rows (plan AW4). Asked of
// git at each turn's end and once a branch has moved, on the folders as they are, committed or not. No Electron import, so tests run it on real
// repositories.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  conflictsSince,
  landingBranchOf,
  landsOn,
  mergeConflicts,
  type Refs,
  refsOf,
  snapshot,
  withGenerated,
} from "@moonvane/core/diff";
import { isGenerated } from "@moonvane/core/generated";
import { branchNames, type LandsOnFile, likelyTargets } from "./lands-on.js";
import { checkoutOf, configOf, onDisk, repositoryOf } from "./repository.js";
import { hasStart } from "./review.js";
import { inGit } from "./session-folder.js";
import type { LandsOn, SessionInfo, WouldConflict } from "./sessions.js";
import { branchIn, branchOf } from "./work-left.js";

type ForecastOptions = {
  sessions: () => readonly SessionInfo[];
  note: (id: string, clashes: WouldConflict[] | undefined) => void;
  /** Where each branch lands that you chose for. */
  chosen: Pick<LandsOnFile, "in" | "set" | "keepOnly">;
  /** Where a session's branch lands; undefined when there is nothing to choose. */
  noteLandsOn: (id: string, landsOn: LandsOn | undefined) => void;
  /** A repository's folders were compared, and `note` heard of each of its sessions. */
  compared: () => void;
  /** A repository's folders couldn't be compared; said once per repository until they can be again. */
  failed: (repository: string, err: unknown) => void;
};

type Folder = { cwd: string; tree: string };

/** The files a checkout would conflict in, without those Review folds away as generated, and where the two parted. */
async function clash(a: Folder, b: Folder | { commit: string }): Promise<{ files: string[]; parted: string } | null> {
  const found = await mergeConflicts(a, b);
  if (!found) return null;
  const all = await withGenerated(
    a.cwd,
    found.files.map((path) => ({ path })),
  );
  const files = all.filter((f) => !isGenerated(f)).map((f) => f.path);
  return files.length === 0 ? null : { files, parted: found.parted };
}

/**
 * Where every branch of the repository is, yours and as last fetched, and which one each checkout is on: a commit, a
 * merge, a fetch or a switch changes `text`.
 */
async function branchesIn(repository: string): Promise<{ refs: Refs; text: string }> {
  const heads = headsIn(repository);
  const refs = await refsOf(repository);
  return { refs, text: refs.text + heads };
}

/** What each worktree of the repository has checked out, from git's own files, since this is asked every few seconds. */
function headsIn(repository: string): string {
  const worktrees = join(dirname(configOf(repository)), "worktrees");
  // Where refs are kept in tables, HEAD always says the same, and the list of tables is what changes.
  const files = (unlessGone(() => readdirSync(worktrees)) ?? []).flatMap((name) =>
    ["HEAD", "reftable/tables.list"].map((file) => join(worktrees, name, file)),
  );
  return files.map((file) => `${file} ${unlessGone(() => readFileSync(file, "utf8")) ?? ""}`).join("\n");
}

/** What `read` gives; undefined where there is nothing, as when a worktree is removed meanwhile. */
function unlessGone<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
}

/** Where a checkout's branch lands, and the refs that says it by. */
type Lands = { refs: Refs; on: LandsOn | undefined };

/** Where the branch of the checkout `cwd` lands, of the repository's branches `names` and as `chosen`. */
function landsBy(
  cwd: string,
  refs: Refs,
  names: readonly string[],
  chosen: ReadonlyMap<string, string | null>,
): LandsOn | undefined {
  const branch = branchOf(cwd, refs)?.name;
  const main = landingBranchOf(refs)?.branch;
  if (main === undefined || branch === undefined || branch === main) return undefined;
  const to = chosen.get(branch);
  const others = names.filter((name) => name !== main && name !== branch);
  const likely = likelyTargets(others, chosen.values());
  // Your choice is always there to see, also one that is gone from the repository.
  if (typeof to === "string" && to !== main && !likely.includes(to)) likely.unshift(to);
  return { branch, main, to: to === undefined ? main : to, likely };
}

/** Every two of `items`, once. */
const pairs = <T>(items: readonly T[]): [T, T][] =>
  items.flatMap((a, i) => items.slice(i + 1).map((b): [T, T] => [a, b]));

/** The pull request a commit's subject names: in brackets at its end as GitHub writes it, or "Merged PR 214: …" as Azure DevOps does. */
function pullOf(subject: string | null): number | undefined {
  const number = subject
    ?.match(/\(#(\d+)\)$|^Merged PR (\d+):|^Merge pull request #(\d+) /)
    ?.slice(1)
    .find(Boolean);
  return number === undefined ? undefined : Number(number);
}

/** What a checkout would conflict in with the branch its work lands on, when that branch holds what it doesn't. */
async function landing(cwd: string, { refs, on }: Lands, folder: () => Promise<Folder>): Promise<WouldConflict | null> {
  if (on?.to === null) return null;
  const target = await landsOn(cwd, refs, on && on.to !== on.main ? on.to : undefined);
  if (!target) return null;
  const here = await folder();
  const found = await clash(here, target);
  const first = found?.files[0];
  if (!found || first === undefined) return null;
  const pull = pullOf(await conflictsSince(here, target.commit, first));
  return { branch: target.branch, ...(pull === undefined ? {} : { pull }), ...found };
}

/**
 * What each session's work would conflict with: the other checkouts' sessions, then the branch it lands on. Sessions
 * that share a checkout share its conflicts.
 */
async function clashesOf(
  sessions: { id: string; checkout: string }[],
  lands: ReadonlyMap<string, Lands>,
): Promise<Map<string, WouldConflict[]>> {
  // A checkout with nothing to merge with has no tree kept: one alone whose branch holds all its target has.
  const trees = new Map<string, Promise<string>>();
  const folder = async (cwd: string): Promise<Folder> => {
    const tree = trees.get(cwd) ?? snapshot(cwd);
    trees.set(cwd, tree);
    return { cwd, tree: await tree };
  };
  const folders = [...new Set(sessions.map((s) => s.checkout))];
  const found = new Map<string, WouldConflict[]>(folders.map((cwd) => [cwd, []]));
  const sessionsIn = (cwd: string) => sessions.filter((s) => s.checkout === cwd).map((s) => s.id);
  if (folders.length > 1) await Promise.all(folders.map(folder));
  for (const [a, b] of pairs(folders)) {
    const both = await clash(await folder(a), await folder(b));
    if (!both) continue;
    found.get(a)?.push(...sessionsIn(b).map((session) => ({ session, ...both })));
    found.get(b)?.push(...sessionsIn(a).map((session) => ({ session, ...both })));
  }
  await Promise.all(
    [...lands].map(async ([cwd, its]) => {
      const target = await landing(cwd, its, () => folder(cwd));
      if (target) found.get(cwd)?.push(target);
    }),
  );
  return new Map(sessions.map((s) => [s.id, found.get(s.checkout) ?? []]));
}

export class Forecasts {
  /** Each session that is compared, with its repository. */
  private known = new Map<string, string>();
  /** The repository of each folder seen, null outside git: asked of the disk once, since the list changes often. */
  private repositories = new Map<string, string | null>();
  private broken = new Set<string>();
  /** Where each repository's branches were when it was compared last. */
  private branches = new Map<string, string>();
  /** Each repository's branches with the newest commit first, and the refs they were read by. */
  private names = new Map<string, { by: string; names: string[] }>();
  /** One repository's reads at a time. */
  private last = new Map<string, Promise<void>>();
  /** The repositories with a forecast that hasn't started: it reads the folders as they are then, so one is enough. */
  private waiting = new Set<string>();

  constructor(private opts: ForecastOptions) {}

  /**
   * The sessions changed. A repository that gained or lost a session is compared again, which also covers the first
   * list after a launch; a session that is no longer compared conflicts with none.
   */
  track(sessions: readonly SessionInfo[]): void {
    const here = new Map<string, string>();
    for (const s of sessions) {
      const repository = this.repositoryOf(s);
      if (repository) here.set(s.id, repository);
    }
    const was = this.known;
    this.known = here;
    const changed = new Set<string>();
    for (const [id, repository] of was) {
      if (here.get(id) === repository) continue;
      changed.add(repository);
      this.opts.note(id, undefined);
      this.opts.noteLandsOn(id, undefined);
    }
    for (const [id, repository] of here) if (was.get(id) !== repository) changed.add(repository);
    for (const repository of changed) this.after(repository);
  }

  /** A session ended a turn: every session in its repository is compared again. */
  turnEnded(id: string): void {
    const repository = this.known.get(id);
    if (repository) this.after(repository);
  }

  /** Compares a repository again once a branch in it has moved, as a commit or a merge in a terminal does (SS12). */
  look(): void {
    for (const repository of new Set(this.known.values())) {
      const was = this.branches.get(repository);
      if (was === undefined || this.waiting.has(repository)) continue;
      branchesIn(repository).then(
        ({ text }) => {
          if (text !== was && this.branches.get(repository) === was) this.after(repository);
        },
        // A repository that can't be read is said by the comparison itself.
        () => this.after(repository),
      );
    }
  }

  /**
   * You said where the work on `branch` lands, which a session is on: a branch, or null when it isn't merged anywhere.
   * Rejects when the folder left `branch` since the menu named it, or there is no branch `to`.
   */
  async landOn(id: string, branch: string, to: string | null): Promise<void> {
    const repository = this.known.get(id);
    const { cwd, landsOn } = this.opts.sessions().find((s) => s.id === id) ?? {};
    if (!repository || !cwd || !landsOn) throw new Error("This session has no branch to choose for.");
    const now = (await branchIn(cwd))?.name;
    if (now !== branch) {
      this.after(repository);
      throw new Error(`The folder is on ${now ?? "no branch"} now, not on ${branch}.`);
    }
    if (to !== null && !(await this.targetsOf(id)).includes(to)) throw new Error(`There is no branch ${to} here.`);
    const main = landingBranchOf(await refsOf(cwd))?.branch;
    this.opts.chosen.set(onDisk(repository), branch, to === main ? undefined : to);
    // The menu says so at once: comparing takes longer, and can fail.
    await this.readLandsOn(repository, this.sessionsIn(repository), await refsOf(repository));
    this.after(repository);
  }

  /** Every branch a session's work can land on, the one with the newest commit first. */
  async targetsOf(id: string): Promise<string[]> {
    const { cwd, landsOn } = this.opts.sessions().find((s) => s.id === id) ?? {};
    if (!cwd || !landsOn) throw new Error("This session has no branch to choose for.");
    return (await branchNames(cwd)).filter((name) => name !== landsOn.branch);
  }

  /** The sessions of a repository, each with its checkout. */
  private sessionsIn(repository: string): { id: string; checkout: string }[] {
    return [...this.known]
      .filter(([, r]) => r === repository)
      .map(([id]) => this.opts.sessions().find((s) => s.id === id))
      .flatMap((s) => (s ? [{ id: s.id, checkout: checkoutOf(s.cwd) }] : []));
  }

  /**
   * Reads where the branch of each of the sessions' checkouts lands, and tells them; undefined on the default branch and
   * on none. `refs` are the repository's.
   */
  private async readLandsOn(
    repository: string,
    sessions: { id: string; checkout: string }[],
    refs: Refs,
  ): Promise<Map<string, Lands>> {
    const checkouts = [...new Set(sessions.map((s) => s.checkout))];
    const [names, ...read] = await Promise.all([
      this.namesIn(repository, refs),
      ...checkouts.map((cwd) => (cwd === repository ? refs : refsOf(cwd))),
    ]);
    const its = checkouts.map((cwd, i) => ({ cwd, refs: read[i] ?? refs }));
    this.forgetGone(
      repository,
      refs,
      its.map((at) => branchOf(at.cwd, at.refs)?.name),
    );
    const chosen = this.opts.chosen.in(onDisk(repository));
    const lands = new Map(
      its.map((at): [string, Lands] => [at.cwd, { refs: at.refs, on: landsBy(at.cwd, at.refs, names, chosen) }]),
    );
    for (const { id, checkout } of sessions)
      if (this.known.get(id) === repository) this.opts.noteLandsOn(id, lands.get(checkout)?.on);
    return lands;
  }

  /** `branchNames`, read again only once a branch of the repository has moved. */
  private async namesIn(repository: string, { text }: Refs): Promise<string[]> {
    const was = this.names.get(repository);
    if (was?.by === text) return was.names;
    const names = await branchNames(repository);
    this.names.set(repository, { by: text, names });
    return names;
  }

  /** Forgets the choices of branches that are gone. `on` are those checked out, of which one can have no commit yet. */
  private forgetGone(repository: string, { all }: Refs, on: readonly (string | undefined)[]): void {
    const local = [...all.keys()].flatMap((name) => /^refs\/heads\/(.+)$/.exec(name)?.[1] ?? []);
    const there = new Set([...local, ...on.filter((branch) => branch !== undefined)]);
    try {
      this.opts.chosen.keepOnly(onDisk(repository), there);
    } catch (err) {
      // The file keeps a line too many, which is no reason to compare nothing.
      this.opts.failed(repository, err);
    }
  }

  /** The repository a session's work would merge in; null for one that only reads, or works outside git. */
  private repositoryOf(s: SessionInfo): string | null {
    if (!hasStart(s)) return null;
    const seen = this.repositories.get(s.cwd);
    if (seen !== undefined) return seen;
    const found = inGit(s.cwd) ? repositoryOf(s.cwd) : null;
    this.repositories.set(s.cwd, found);
    return found;
  }

  private async forecast(repository: string): Promise<void> {
    this.branches.delete(repository);
    const { refs, text } = await branchesIn(repository);
    const sessions = this.sessionsIn(repository);
    const lands = await this.readLandsOn(repository, sessions, refs);
    const clashes = await clashesOf(sessions, lands);
    for (const { id } of sessions) {
      // A session that left while git compared is no longer on the list of this repository.
      if (this.known.get(id) !== repository) continue;
      const found = clashes.get(id) ?? [];
      this.opts.note(id, found.length === 0 ? undefined : found);
    }
    this.branches.set(repository, text);
    this.opts.compared();
  }

  private after(repository: string): void {
    if (this.waiting.has(repository)) return;
    this.waiting.add(repository);
    // After the one before it, however that ended.
    const run = () => {
      this.waiting.delete(repository);
      return this.forecast(repository);
    };
    const next = (this.last.get(repository) ?? Promise.resolve()).then(run, run).then(
      () => void this.broken.delete(repository),
      (err: unknown) => {
        if (!this.broken.has(repository)) this.opts.failed(repository, err);
        this.broken.add(repository);
        // A line from an earlier forecast may no longer hold, and nothing on the row would say so.
        for (const [id, r] of this.known) if (r === repository) this.opts.note(id, undefined);
      },
    );
    this.last.set(repository, next);
  }
}
