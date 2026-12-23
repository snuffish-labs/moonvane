// Whether sessions that work in one repository, each in a checkout of its own, would conflict if their folders were
// merged now, for their rows (plan AW4). Asked of git at each turn's end, on the folders as they are, committed or
// not. No Electron import, so tests run it on real repositories.

import { mergeConflicts, snapshot, withGenerated } from "@moonvane/core/diff";
import { isGenerated } from "@moonvane/core/generated";
import { checkoutOf, repositoryOf } from "./repository.js";
import { hasStart } from "./review.js";
import { inGit } from "./session-folder.js";
import type { SessionInfo, WouldConflict } from "./sessions.js";

type ForecastOptions = {
  sessions: () => readonly SessionInfo[];
  note: (id: string, clashes: WouldConflict[] | undefined) => void;
  /** A repository's folders couldn't be compared; said once per repository until they can be again. */
  failed: (repository: string, err: unknown) => void;
};

/** The files two checkouts would conflict in, without those Review folds away as generated. */
async function clash(a: { cwd: string; tree: string }, b: { cwd: string; tree: string }): Promise<string[]> {
  const files = (await mergeConflicts(a, b)).map((path) => ({ path }));
  return (await withGenerated(a.cwd, files)).filter((f) => !isGenerated(f)).map((f) => f.path);
}

/** Every two of `items`, once. */
const pairs = <T>(items: readonly T[]): [T, T][] =>
  items.flatMap((a, i) => items.slice(i + 1).map((b): [T, T] => [a, b]));

/** What each session's work would conflict with, the sessions that share a checkout sharing its conflicts. */
async function clashesOf(sessions: { id: string; checkout: string }[]): Promise<Map<string, WouldConflict[]>> {
  const folders = [...new Set(sessions.map((s) => s.checkout))];
  // One checkout has nothing to merge with: no tree is kept for it.
  const checkouts =
    folders.length < 2 ? [] : await Promise.all(folders.map(async (cwd) => ({ cwd, tree: await snapshot(cwd) })));
  const clashes = new Map<string, WouldConflict[]>(sessions.map((s) => [s.id, []]));
  for (const [a, b] of pairs(checkouts)) {
    const files = await clash(a, b);
    if (files.length === 0) continue;
    for (const s of sessions) {
      const other = s.checkout === a.cwd ? b.cwd : s.checkout === b.cwd ? a.cwd : null;
      clashes.get(s.id)?.push(...sessions.filter((o) => o.checkout === other).map((o) => ({ session: o.id, files })));
    }
  }
  return clashes;
}

export class Forecasts {
  /** Each session that is compared, with its repository. */
  private known = new Map<string, string>();
  /** The repository of each folder seen, null outside git: asked of the disk once, since the list changes often. */
  private repositories = new Map<string, string | null>();
  private broken = new Set<string>();
  /** One repository's reads at a time. */
  private last = new Map<string, Promise<void>>();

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
    }
    for (const [id, repository] of here) if (was.get(id) !== repository) changed.add(repository);
    for (const repository of changed) this.after(repository);
  }

  /** A session ended a turn: every session in its repository is compared again. */
  turnEnded(id: string): void {
    const repository = this.known.get(id);
    if (repository) this.after(repository);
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
    const sessions = [...this.known]
      .filter(([, r]) => r === repository)
      .map(([id]) => this.opts.sessions().find((s) => s.id === id))
      .flatMap((s) => (s ? [{ id: s.id, checkout: checkoutOf(s.cwd) }] : []));
    // A session that left while git compared is no longer on the list of this repository.
    for (const [id, found] of await clashesOf(sessions)) {
      if (this.known.get(id) === repository) this.opts.note(id, found.length === 0 ? undefined : found);
    }
  }

  private after(repository: string): void {
    const next = (this.last.get(repository) ?? Promise.resolve())
      .then(() => this.forecast(repository))
      .then(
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
