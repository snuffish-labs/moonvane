// MoonVane: what Claude changed in each session, for the Review tab (plan step 6b). Each scope is a diff from a point
// in time: the folder as the session found it, as it was when the latest turn started or the user last reviewed it
// (without what came in from main since), where its branch left main, or its last commit.

import { realpathSync } from "node:fs";
import { join } from "node:path";
import {
  blobBase64,
  blobLines,
  branchBase,
  diffSince,
  type FileDiff,
  type Hunk,
  type Point,
  pointNow,
  repoRoot,
  revertHunk,
  withGenerated,
  workSince,
} from "@moonvane/core/diff";
import { isGenerated } from "@moonvane/core/generated";
import { lastCommit } from "@moonvane/core/git-feeds";
import { sessionEditorLink } from "../settings/editor.js";
import { hasWork, type SessionInfo } from "./sessions.js";

/** This turn, Since I looked (what the row last counted, or your review after it), Since my review, Whole session, Branch vs main, or Not committed. */
export type ReviewScope = "turn" | "looked" | "review" | "session" | "branch" | "uncommitted";

/** A file the session changed: its full path, and the path its diff goes by, which starts at the repository's root. */
export type ChangedFile = { file: string; path: string };

type Kept = Point | { error: Error };

// Held as a result, not a rejected promise: a folder outside git is ordinary, and fails only when asked for a diff.
function pointOf(cwd: string): Promise<Kept> {
  return pointNow(cwd).catch((err: unknown): Kept => ({ error: err instanceof Error ? err : new Error(String(err)) }));
}

/**
 * Whether a session's folder can be kept as its start: a read-only one or a coordinator changes nothing to review, and
 * your own pull request's folder is there only once its branch was checked out.
 */
export const hasStart = (s: SessionInfo): boolean => hasWork(s) && (!s.own || s.state === "running");

export class Reviews {
  private sessions = new Map<
    string,
    {
      cwd: string;
      start: Promise<Kept>;
      turn?: Promise<Kept>;
      /** The folder as Review last read it: what the user sees, though Claude may have gone on since. */
      read?: Point;
      review?: Point;
      looked?: Promise<Kept> | Point;
      /** Where the last count that found changes began, or the review sent after it: what Since I looked shows from. */
      counted?: Promise<Kept> | Point;
    }
  >();

  /**
   * Keeps the folder as it is when a session first appears; a restart under the same id keeps the first one. Resolves
   * once it is kept, and never rejects.
   */
  async track(id: string, cwd: string): Promise<void> {
    if (this.sessions.has(id)) return;
    const start = pointOf(cwd);
    this.sessions.set(id, { cwd, start });
    await start;
  }

  /** Drops snapshots for sessions no longer in `activeIds` (archived or removed) so they do not accumulate in memory. */
  prune(activeIds: ReadonlySet<string>): void {
    for (const id of this.sessions.keys()) {
      if (!activeIds.has(id)) this.sessions.delete(id);
    }
  }

  /** Keeps the folder as it is when a turn starts, for This turn. Resolves once it is kept, and never rejects. */
  async turnStarted(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) return;
    session.turn = pointOf(session.cwd);
    await session.turn;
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
  }

  /** Keeps the folder as it is when the user stops looking at a session, for what changed since. Never rejects. */
  async lookedAway(id: string): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    session.looked = pointOf(session.cwd);
    await session.looked;
  }

  /**
   * The lines added and removed in session `id`'s folder since the user last looked at it, or since it started. A
   * generated file's lines don't count, as Review folds them away. A count that finds lines is what Since I looked
   * shows from then on.
   */
  async sinceLooked(id: string): Promise<{ added: number; removed: number }> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    const { counted } = session;
    const from = session.looked ?? session.start;
    const point = await from;
    if ("error" in point) throw point.error;
    const files = await withGenerated(session.cwd, await workSince(session.cwd, point));
    const read = files.filter((f) => !isGenerated(f));
    const count = { added: read.reduce((n, f) => n + f.added, 0), removed: read.reduce((n, f) => n + f.removed, 0) };
    // Since I looked stays on what was counted while you read it, though looking away moves the mark.
    // A review sent while this counted has settled it.
    if (count.added + count.removed > 0 && session.counted === counted) session.counted = from;
    return count;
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

  /** Takes one hunk of what Claude changed back out of `path` in session `id`'s folder. */
  revert(id: string, path: string, hunk: Hunk): Promise<void> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    return revertHunk(session.cwd, path, hunk);
  }

  /** What Review shows in `scope`. */
  async diff(id: string, scope: ReviewScope): Promise<FileDiff[]> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    // Before the diff, so an edit that lands in between shows again rather than counting as reviewed.
    const read = await pointNow(session.cwd);
    const files = await this.changes(id, scope);
    session.read = read;
    return files;
  }

  private async changes(id: string, scope: ReviewScope): Promise<FileDiff[]> {
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    if (scope === "branch")
      return withGenerated(session.cwd, await diffSince(session.cwd, await branchBase(session.cwd)));
    if (scope === "uncommitted") {
      // The whole repository, as git status counts, also from a folder inside it.
      const root = await repoRoot(realpathSync(session.cwd));
      return withGenerated(root, await diffSince(root, await lastCommit(root)));
    }
    // Before its first turn, count or review, those scopes are everything since the session started.
    const since = { turn: session.turn, looked: session.counted, review: session.review, session: undefined }[scope];
    const point = await (since ?? session.start);
    if ("error" in point) throw point.error;
    return withGenerated(session.cwd, await workSince(session.cwd, point));
  }

  /** The files session `id` has changed since it started, without their diffs. */
  async changed(id: string): Promise<ChangedFile[]> {
    const files = await this.changes(id, "session");
    const session = this.sessions.get(id);
    if (!session) throw new Error(`No session ${id} to review`);
    const root = await repoRoot(session.cwd);
    return files.map(({ path }) => ({ file: join(root, path), path }));
  }
}
