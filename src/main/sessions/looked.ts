// What changed in each session's folder since you last looked at the session, for its row (plan AW3, decision 0066).
// You look at a session while the focused window shows it; when that ends, its folder is kept as it is, and the row
// counts from there. No Electron import, so tests run it on real folders.

import { hasStart } from "./review.js";
import { inGit } from "./session-folder.js";
import type { SessionInfo, SinceLooked } from "./sessions.js";

/** How long a session must have been shown to count as looked at: one passed on the way to another isn't. */
export const LOOKED_MS = 3000;

type LookedOptions = {
  sessions: () => readonly SessionInfo[];
  /** The sessions on screen with `id`: the active tab of each pane of its workspace. */
  onScreenWith: (id: string) => readonly string[];
  /** Keeps a session's folder as it is now. */
  keep: (id: string) => Promise<void>;
  /** The lines added and removed in a session's folder since it was kept, or since it started. */
  count: (id: string) => Promise<{ added: number; removed: number }>;
  note: (id: string, since: SinceLooked | undefined) => void;
  /** You looked at a session until `at`. */
  saw: (id: string, at: number) => void;
  /** A session's folder couldn't be kept or counted; said once per session until it can be again. */
  failed: (id: string, err: unknown) => void;
  now: () => number;
};

/** Whether a session has work of its own to count: a read-only one changes nothing, and git counts the rest. */
const counted = (s: SessionInfo) => hasStart(s) && inGit(s.cwd);

export class Looked {
  /** The sessions being looked at, each with when that began. */
  private looking = new Map<string, number>();
  /** When each session was last looked at, or first seen, and the turns it ended since. */
  private marks = new Map<string, { turns: number; at: number }>();
  private broken = new Set<string>();
  /** One session's reads at a time, so a count never runs against a folder that is still being kept. */
  private last = new Map<string, Promise<void>>();

  constructor(private opts: LookedOptions) {}

  /** The sessions changed: a new one counts from now, and a gone one is forgotten. */
  track(sessions: readonly SessionInfo[]): void {
    const ids = new Set(sessions.map((s) => s.id));
    for (const id of ids) if (!this.marks.has(id)) this.marks.set(id, { turns: 0, at: this.opts.now() });
    for (const id of this.marks.keys()) {
      if (ids.has(id)) continue;
      this.marks.delete(id);
      this.looking.delete(id);
      this.broken.delete(id);
      this.last.delete(id);
    }
  }

  /** The window shows session `id` and has the focus; null when it shows no session or isn't in front. */
  look(id: string | null): void {
    const now = this.opts.now();
    const shown = new Set(id === null ? [] : this.opts.onScreenWith(id));
    for (const [was, since] of this.looking) {
      if (shown.has(was)) continue;
      this.looking.delete(was);
      if (now - since >= LOOKED_MS) this.lookedAway(was);
    }
    for (const s of shown) if (!this.looking.has(s)) this.looking.set(s, now);
  }

  /**
   * A session ended a turn: it, and every session that shares its folder, counts again. Not one you are looking at:
   * its row keeps what you came for, and what it does while you watch is seen.
   */
  turnEnded(id: string): void {
    const sessions = this.opts.sessions();
    const cwd = sessions.find((s) => s.id === id)?.cwd;
    const mark = this.marks.get(id);
    if (mark && !this.watched(id)) mark.turns += 1;
    for (const s of sessions) {
      if (s.cwd === cwd && counted(s) && !this.watched(s.id)) this.after(s.id, () => this.recount(s.id));
    }
  }

  /** MoonVane quits: what the window still shows has been looked at. No folder is kept, since each count starts over at launch. */
  quit(): void {
    for (const id of this.looking.keys()) if (this.watched(id)) this.opts.saw(id, this.opts.now());
  }

  /** Whether a session has been shown long enough to count as looked at. */
  private watched(id: string): boolean {
    const since = this.looking.get(id);
    return since !== undefined && this.opts.now() - since >= LOOKED_MS;
  }

  private lookedAway(id: string): void {
    if (!this.marks.has(id)) return;
    const at = this.opts.now();
    this.marks.set(id, { turns: 0, at });
    this.opts.note(id, undefined);
    this.opts.saw(id, at);
    if (!this.opts.sessions().some((s) => s.id === id && counted(s))) return;
    // Archived while an earlier read ran: there is no folder to keep any more.
    this.after(id, async () => void (this.marks.has(id) && (await this.opts.keep(id))));
  }

  private async recount(id: string): Promise<void> {
    const mark = this.marks.get(id);
    if (!mark) return;
    const { added, removed } = await this.opts.count(id);
    // Looked at again while git counted: that count is of what has been seen.
    if (this.marks.get(id) !== mark) return;
    this.opts.note(id, added + removed === 0 ? undefined : { added, removed, ...mark });
  }

  private after(id: string, read: () => Promise<void>): void {
    const next = (this.last.get(id) ?? Promise.resolve()).then(read).then(
      () => void this.broken.delete(id),
      (err: unknown) => {
        if (!this.broken.has(id)) this.opts.failed(id, err);
        this.broken.add(id);
      },
    );
    this.last.set(id, next);
  }
}
