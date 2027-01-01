// MoonVane: what Claude changed in each session, for the Review tab (plan step 6b). Each scope is a diff from a point
// in time: the folder as the session found it, as it was when the latest turn started or the user last reviewed it
// (without what came in from main since), where its branch left main, where it parted from the work it would conflict
// with, or its last commit.

import { existsSync, realpathSync, statSync } from "node:fs";
import { join } from "node:path";
import {
  blobBase64,
  blobLines,
  branchBase,
  diffSince,
  editLines,
  type FileDiff,
  git,
  type Hunk,
  overMain,
  type Point,
  pointNow,
  repoRoot,
  revertHunk,
  withGenerated,
  workSince,
} from "@moonvane/core/diff";
import { isGenerated } from "@moonvane/core/generated";
import { lastCommit } from "@moonvane/core/git-feeds";
import { isObject } from "@moonvane/core/json-file";
import type { HostMsg } from "@moonvane/core/protocol";
import type { Editors, SessionDiff } from "../../shared/ipc.js";
import type { FilesSince } from "../../shared/rewind-files.js";
import { sessionEditorLink } from "../settings/editor.js";
import { checkoutOf } from "./repository.js";
import type { ReviewStarts } from "./review-points.js";
import { hasWork, type SessionInfo } from "./sessions.js";
import { type Kept, TurnFiles } from "./turn-files.js";

/** This turn, Since I looked (what the row last counted, or your review after it), Since my review, Whole session, Branch vs main, Since they parted, or Not committed. */
export type ReviewScope = "turn" | "looked" | "review" | "session" | "branch" | "parted" | "uncommitted";

/** A scope as main is asked for it: Since they parted comes with the commit, which the merge forecast gave the row. */
export type AskedScope = Exclude<ReviewScope, "parted"> | { parted: string };

const SCOPES = ["turn", "looked", "review", "session", "branch", "uncommitted"] as const;

/** What the page, or a MoonVane that asks a server, calls a scope. */
export function parseReviewScope(scope: unknown): AskedScope {
  const { parted } = isObject(scope) ? scope : {};
  // A whole commit id, so nothing the page sends reaches git as a branch or an option.
  if (typeof parted === "string" && /^[0-9a-f]{40,64}$/.test(parted)) return { parted };
  const known = SCOPES.find((s) => s === scope);
  if (!known) throw new Error("MoonVane got a review request it can't read.");
  return known;
}

/** A file the session changed: its full path, and the path its diff goes by, which starts at the repository's root. */
export type ChangedFile = { file: string; path: string };

/** Whether a scope is of the whole repository, also from a folder inside it. */
const isWhole = (scope: AskedScope) => scope === "uncommitted" || typeof scope === "object";

/** Whether the work in the folder changed from `was` to `now`, whatever came in from main meanwhile. */
async function isChanged(cwd: string, was: Point, now: Point): Promise<boolean> {
  if (was.tree === now.tree) return false;
  // Where git can't move it over main, it shows as changed, as This turn's own diff then says why.
  return (await overMain(cwd, was, now).catch(() => was.tree)) !== now.tree;
}

// Held as a result, not a rejected promise: a folder outside git is ordinary, and fails only when asked for a diff.
function keptNow(cwd: string): Promise<Kept> {
  return pointNow(cwd).catch((err: unknown): Kept => ({ error: err instanceof Error ? err : new Error(String(err)) }));
}

/**
 * Whether a session's folder can be kept as its start: a read-only one or a coordinator changes nothing to review, and
 * your own pull request's folder is there only once its branch was checked out.
 */
export const hasStart = (s: SessionInfo): boolean => hasWork(s) && (!s.own || s.state === "running");

/** Whether only other sessions edited a file. */
const isOthers = ({ editors }: SessionDiff) => editors?.self === false && editors.others.length > 0;

/** How far back a file's last commit is looked for: longer than a session's edits stay uncommitted. */
const COMMITTED_SINCE = "--since=30.days";

/** When each file was last committed, in ms since the epoch, by its path from the repository's root. */
async function lastCommitted(root: string): Promise<Map<string, number>> {
  // Before the first commit git has no log, and no file was committed.
  const log = ["log", COMMITTED_SINCE, "--no-renames", "--name-only", "--format=%x00%ct"];
  const out = await git(root, log).catch(() => "");
  const found = new Map<string, number>();
  for (const commit of out.split("\0").slice(1)) {
    const [time, ...paths] = commit.split("\n").filter(Boolean);
    // Newest first, so the first one that names a file is its last.
    for (const path of paths) if (!found.has(path)) found.set(path, Number(time) * 1000);
  }
  return found;
}

/** From when edits count: a time (null: ever), and for each file since it was last `committed`. */
type From = { since: number | null; committed?: ReadonlyMap<string, number> };

/** Who edited each file of session `id`'s folder since then; null when no other session works there. */
type WhoEdited = (
  id: string,
  since: number | null,
  committed?: ReadonlyMap<string, number>,
) => Promise<((path: string) => Editors) | null>;

/** Where each scope that starts at a time starts from. */
type Starts = {
  start: Kept;
  turn: Kept | undefined;
  changedTurn: Point | undefined;
  counted: Kept | undefined;
  review: Point | undefined;
};

/** Where `scope` starts from, for the folder as it was at `now`. */
async function pointOf(
  cwd: string,
  scope: "turn" | "looked" | "review" | "session",
  { start, turn, changedTurn, counted, review }: Starts,
  now: Point,
): Promise<Kept> {
  // The latest turn has changed nothing, so the one before it is still the turn to show.
  if (scope === "turn" && changedTurn && turn && !("error" in turn) && !(await isChanged(cwd, turn, now)))
    return changedTurn;
  // Before its first turn, count or review, those scopes are everything since the session started.
  return { turn, looked: counted, review, session: undefined }[scope] ?? start;
}

/** Where a session's points are kept from one launch to the next, by its id in this one. */
type Launches = { of: (id: string) => ReviewStarts | undefined; keep: (id: string, starts: ReviewStarts) => void };

/** Whether git still has the point: it clears out what no branch leads to after some weeks. */
async function hasPoint(cwd: string, { tree, head }: Point): Promise<boolean> {
  const has = (what: string) =>
    git(cwd, ["cat-file", "-e", what]).then(
      () => true,
      () => false,
    );
  return (await has(tree)) && (head === undefined || (await has(head)));
}

/** The point, or undefined for none and for a folder that couldn't be kept. */
const settled = async (kept: Promise<Kept> | Point | undefined): Promise<Point | undefined> => {
  const point = await kept;
  return point && !("error" in point) ? point : undefined;
};

export class Reviews {
  constructor(
    private whoEdited: WhoEdited = async () => null,
    private launches: Launches = { of: () => undefined, keep: () => undefined },
  ) {}

  private sessions = new Map<
    string,
    {
      cwd: string;
      start: Promise<Kept>;
      /** Whether its start is there, and with it the points the last launch kept. */
      isKept: boolean;
      turn?: Promise<Kept>;
      /** Where the last turn before it that changed anything started: a question to Claude is a turn that doesn't. */
      changedTurn?: Point;
      /** The folder as Review last read it: what the user sees, though Claude may have gone on since. */
      read?: Point;
      /** Counts its reads, since one that started earlier can end later. */
      reads: number;
      /** The same for the whole repository, where the scope Review showed is that and the folder is below its top. */
      readWhole?: { root: string; point: Point } | undefined;
      review?: Point;
      looked?: Promise<Kept> | Point;
      /** Where the last count that found changes began, or the review sent after it: what Since I looked shows from. */
      counted?: Promise<Kept> | Point;
      /** The folder at each of your messages, for Rewind. */
      turns: TurnFiles;
      /** The folder as Rewind last listed what changed in it. */
      listed?: Point;
    }
  >();

  /**
   * Keeps the folder as it is when a session first appears; a restart under the same id keeps the first one, and so
   * does one that was open at the last launch. Resolves once it is kept, and never rejects.
   */
  async track(id: string, cwd: string): Promise<void> {
    if (this.sessions.has(id)) return;
    const before = this.launches.of(id);
    const start = before ? this.fromBefore(id, cwd, before) : keptNow(cwd);
    const session = { cwd, start, isKept: false, reads: 0, turns: new TurnFiles() };
    this.sessions.set(id, session);
    await start;
    session.isKept = true;
    await this.keepPoints(id);
  }

  /** The start that the last launch kept, with the session's later points set. The folder as it is once git lost it. */
  private async fromBefore(id: string, cwd: string, before: ReviewStarts): Promise<Kept> {
    const still = async (point: Point | undefined) => (point && (await hasPoint(cwd, point)) ? point : undefined);
    const start = await still(before.start);
    if (!start) return keptNow(cwd);
    const later = [before.turn, before.changedTurn, before.review, before.looked, before.counted].map(still);
    const [turn, changedTurn, review, looked, counted] = await Promise.all(later);
    const session = this.sessions.get(id);
    if (!session) return start;
    // What came in the meantime is newer.
    if (turn) session.turn ??= Promise.resolve(turn);
    if (changedTurn) session.changedTurn ??= changedTurn;
    if (review) session.review ??= review;
    if (looked) session.looked ??= looked;
    if (counted) session.counted ??= counted;
    return start;
  }

  /** Has the next launch know where session `id`'s scopes start. */
  private async keepPoints(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) return;
    const start = await settled(session.start);
    if (!start) return;
    const [turn, looked, counted] = await Promise.all([session.turn, session.looked, session.counted].map(settled));
    const { changedTurn, review } = session;
    if (this.sessions.get(id) !== session) return;
    this.launches.keep(id, {
      start,
      ...(turn && { turn }),
      ...(changedTurn && { changedTurn }),
      ...(review && { review }),
      ...(looked && { looked }),
      ...(counted && { counted }),
    });
  }

  /** Drops snapshots for sessions no longer in `activeIds` (archived or removed) so they do not accumulate in memory. */
  prune(activeIds: ReadonlySet<string>): void {
    for (const id of this.sessions.keys()) {
      if (!activeIds.has(id)) this.sessions.delete(id);
    }
  }

  /**
   * The git trees of the session's folder as the session found it and as it is now, `at` this time; rejects with why it
   * kept no start.
   */
  async trees(id: string): Promise<{ from: string; to: string; at: number }> {
    const session = this.sessions.get(id);
    const start = await session?.start;
    if (!session || !start) throw new Error(`No session ${id} to review`);
    if ("error" in start) throw start.error;
    const at = Date.now();
    return { from: start.tree, to: (await pointNow(session.cwd)).tree, at };
  }

  /** Keeps the folder as it is when a turn starts, for This turn. Resolves once it is kept, and never rejects. */
  async turnStarted(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) return;
    const last = session.turn;
    session.turn = keptNow(session.cwd);
    const [was, now] = await Promise.all([last, session.turn]);
    if (was && !("error" in was) && !("error" in now) && (await isChanged(session.cwd, was, now)))
      session.changedTurn = was;
    await this.keepPoints(id);
  }

  /** What session `id` says of itself: the folder is kept as Claude begins on a message, and as it is done. */
  /** `repeats`: the session ran on through a restart of MoonVane, so its turn began before that. */
  heard(id: string, msg: HostMsg, repeats = false): void {
    if (msg.type === "turn" && !repeats) void this.turnStarted(id);
    const session = this.sessions.get(id);
    if (!session) return;
    if (msg.type === "begins") session.turns.started(msg.id, keptNow(session.cwd));
    if (msg.type === "idle") session.turns.ended(keptNow(session.cwd));
    if (msg.type === "copied") session.turns.copied(msg.ids);
  }

  /** The files that changed since your message `of`, for Rewind; null when the folder wasn't kept then, or is outside git. */
  async sinceMessage(id: string, of: string): Promise<FilesSince | null> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to rewind`);
    const top = checkoutOf(session.cwd);
    if (!existsSync(join(top, ".git"))) return null;
    const seen = await pointNow(session.cwd);
    const since = await session.turns.since(session.cwd, of, seen);
    if (!since) return null;
    session.listed = seen;
    // One that git only began to ignore since isn't deleted: it stays as it is.
    const isThere = (path: string) => statSync(join(top, path), { throwIfNoEntry: false })?.isFile() === true;
    const listed = since.files.filter((file) => file.status !== "deleted" || !isThere(file.path));
    const files = await this.withEditors(id, listed, { since: since.at * 1000 });
    return {
      files: files.map(({ hunks: _, blob: _blob, oldBlob: _was, generated: _made, ...file }) => ({
        ...file,
        outside: since.outside.has(file.path) || since.outside.has(file.oldPath ?? ""),
      })),
      seen: seen.tree,
    };
  }

  /** Puts `paths` back as they were at your message `of`. `seen`: as `sinceMessage` named the folder it read. */
  async putBack(id: string, of: string, paths: readonly string[], seen: string): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to rewind`);
    if (session.listed?.tree !== seen) throw new Error("The files were listed again since. Look at them once more.");
    await session.turns.putBack(session.cwd, of, paths, session.listed, () => keptNow(session.cwd));
  }

  /**
   * Keeps the folder as Review last read it when the user sends a review: for Since my review, for the row's count,
   * and for Since I looked until that count finds changes. Resolves once it is kept.
   */
  async reviewed(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    const point = session.read ?? (await pointNow(session.cwd));
    session.review = point;
    session.looked = point;
    session.counted = point;
    await this.keepPoints(id);
  }

  /** Keeps the folder as it is when the user stops looking at a session, for what changed since. Never rejects. */
  async lookedAway(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    session.looked = keptNow(session.cwd);
    await session.looked;
    await this.keepPoints(id);
  }

  /**
   * The lines added and removed in session `id`'s folder since the user last looked at it, or since it started. A
   * generated file's lines don't count, as Review folds them away, nor do those of a file only other sessions edited. A count that finds lines is what Since I looked
   * shows from then on.
   */
  async sinceLooked(id: string): Promise<{ added: number; removed: number }> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    await session.start;
    const { counted } = session;
    const from = session.looked ?? session.start;
    const point = await from;
    if ("error" in point) throw point.error;
    const now = await pointNow(session.cwd);
    const files = await withGenerated(session.cwd, await workSince(session.cwd, point, now));
    const edited = await this.withEditors(id, files, { since: point.at * 1000 });
    const read = edited.filter((f) => !isGenerated(f) && !isOthers(f));
    const count = { added: read.reduce((n, f) => n + f.added, 0), removed: read.reduce((n, f) => n + f.removed, 0) };
    // Since I looked stays on what was counted while you read it, though looking away moves the mark.
    // A review sent while this counted has settled it.
    if (count.added + count.removed > 0 && session.counted === counted && counted !== from) {
      session.counted = from;
      await this.keepPoints(id);
    }
    return count;
  }

  /** The blob id of each of `paths`, from the repository's root, as Review last read session `id`'s folder; null for one not there. */
  async blobs(id: string, paths: readonly string[]): Promise<(string | null)[]> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    const { tree } = session.readWhole?.point ?? session.read ?? (await pointNow(session.cwd));
    const listed = await git(session.cwd, ["ls-tree", "-z", "--full-tree", tree, "--", ...paths]);
    const found = new Map(
      listed.split("\0").flatMap((entry) => {
        const [, blob, path] = /^\d+ blob ([0-9a-f]+)\t(.+)$/s.exec(entry) ?? [];
        return blob && path ? [[path, blob] as const] : [];
      }),
    );
    return paths.map((path) => found.get(path) ?? null);
  }

  /** A file's lines in session `id`'s repository, by its blob id, for "show more lines". */
  lines(id: string, blob: string): Promise<string[]> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    return blobLines(session.cwd, blob);
  }

  /** A picture's bytes in base64 from session `id`'s repository, by its blob id, now or before the change. */
  image(id: string, blob: string): Promise<string> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    return blobBase64(session.cwd, blob);
  }

  /** The link that opens `path` (relative to session `id`'s folder, or absolute) in the editor, at `line`. */
  editorLink(id: string, path: string, line: number | null): string {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    return sessionEditorLink(session.cwd, path, line);
  }

  /** The same for a path as the changes have it: from the root of the repository, whose folder below it can be `id`'s. */
  async changeLink(id: string, path: string, line: number | null): Promise<string> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    return sessionEditorLink(await repoRoot(realpathSync(session.cwd)), path, line);
  }

  /** Takes one hunk of what Claude changed back out of `path` in session `id`'s folder. */
  revert(id: string, path: string, hunk: Hunk): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    return revertHunk(session.cwd, path, hunk);
  }

  /** Writes the user's own edit of `path` in session `id`'s folder: the lines they read as `del`, theirs as `add`. */
  edit(id: string, path: string, hunk: Hunk): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    return editLines(session.cwd, path, hunk);
  }

  /** What Review shows in `scope`. */
  async diff(id: string, scope: AskedScope): Promise<SessionDiff[]> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    session.reads += 1;
    const { reads } = session;
    // With its start come the later points the last launch kept.
    if (!session.isKept) await session.start;
    // Before the folder is read: a turn that starts meanwhile would start after it, and show its edits backwards.
    const { changedTurn, review } = session;
    const [start, turn, counted] = await Promise.all([session.start, session.turn, session.counted]);
    const starts: Starts = { start, turn, changedTurn, counted, review };
    // The diff goes up to this, so an edit that lands meanwhile shows again rather than counting as reviewed.
    const read = await pointNow(session.cwd);
    const root = isWhole(scope) ? await repoRoot(realpathSync(session.cwd)) : null;
    const readWhole = root && root !== realpathSync(session.cwd) ? { root, point: await pointNow(root) } : undefined;
    const [files, from] = await Promise.all([
      this.changes(session.cwd, scope, starts, read, readWhole?.point ?? read),
      this.fromOf(session.cwd, scope, starts, read),
    ]);
    const edited = await this.withEditors(id, files, from);
    if (reads === session.reads) Object.assign(session, { read, readWhole });
    return edited;
  }

  /** The files with who edited each since then, where other sessions work in the folder too. */
  private async withEditors(id: string, files: FileDiff[], { since, committed }: From): Promise<SessionDiff[]> {
    const editorsOf = await this.whoEdited(id, since, committed);
    if (!editorsOf) return files;
    return files.map((f) => {
      const [now, was] = [editorsOf(f.path), f.oldPath ? editorsOf(f.oldPath) : null];
      const others = [...new Set([...now.others, ...(was?.others ?? [])])];
      return { ...f, editors: { self: now.self || was?.self === true, others } };
    });
  }

  /** How many files of session `id`'s folder have changed since Review last read it. */
  async newer(id: string): Promise<number> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    if (session.readWhole) return (await workSince(session.readWhole.root, session.readWhole.point)).length;
    return session.read ? (await workSince(session.cwd, session.read)).length : 0;
  }

  /** What changed up to `now`, the folder as it was read, or `whole`, the repository around it. */
  private async changes(cwd: string, scope: AskedScope, starts: Starts, now: Point, whole: Point): Promise<FileDiff[]> {
    if (scope === "branch") return withGenerated(cwd, await diffSince(cwd, await branchBase(cwd, now.head), now.tree));
    if (isWhole(scope)) {
      // The whole repository, as git status and the merge forecast count, also from a folder inside it.
      const root = await repoRoot(realpathSync(cwd));
      const from = typeof scope === "object" ? scope.parted : (whole.head ?? (await lastCommit(root)));
      return withGenerated(root, await diffSince(root, from, whole.tree));
    }
    const point = await pointOf(cwd, scope, starts, now);
    if ("error" in point) throw point.error;
    return withGenerated(cwd, await workSince(cwd, point, now));
  }

  /** From when the edits count that `scope` can show; what was committed before it isn't in it. */
  private async fromOf(cwd: string, scope: AskedScope, starts: Starts, now: Point): Promise<From> {
    if (scope === "uncommitted") return { since: null, committed: await lastCommitted(cwd) };
    if (scope === "branch" || typeof scope === "object") {
      const from = scope === "branch" ? await branchBase(cwd, now.head) : scope.parted;
      return { since: Number(await git(cwd, ["log", "-1", "--no-show-signature", "--format=%ct", from])) * 1000 };
    }
    const point = await pointOf(cwd, scope, starts, now);
    return { since: "error" in point ? null : point.at * 1000 };
  }

  /** The files session `id` has changed since it started, without their diffs. */
  async changed(id: string): Promise<ChangedFile[]> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    const start = await session.start;
    if ("error" in start) throw start.error;
    const files = await workSince(session.cwd, start);
    const root = await repoRoot(session.cwd);
    return files.map(({ path }) => ({ file: join(root, path), path }));
  }
}
