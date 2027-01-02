// How each done session's work was checked, for its row (plan AW1): read from the session's transcript when it is marked
// done, and again after each turn it ends while done. No Electron import, so tests read real transcripts.

import { readFile } from "node:fs/promises";
import { findTranscript } from "@moonvane/core/cwd";
import { antigravityHistorySession, SESSION_ID } from "@moonvane/core/history";
import type { Checked } from "../../shared/test-runs.js";
import { checkedOf } from "../plans/phase-checks.js";
import type { SessionInfo } from "./sessions.js";

type DoneChecksOptions = {
  sessions: () => readonly SessionInfo[];
  /** The provider session id a session goes on with; null before its first turn. */
  claudeSession: (id: string) => string | null;
  /** The file of the plan a session runs; null when it runs none. */
  planFile: (id: string) => string | null;
  /** The folder Claude Code keeps its transcripts under. */
  projects: string;
  /** How the session's work was checked; null when it edited nothing, or its transcript couldn't be read. */
  note: (id: string, checked: Checked | null) => void;
  failed: (id: string, err: unknown) => void;
};

/** How the work of a Claude Code session in `cwd` was checked, as `checkedOf` says. Null for non-Claude sessions. */
export async function checkedIn(
  claude: string,
  cwd: string,
  plan: string | null,
  projects: string,
): Promise<Checked | null> {
  if (!SESSION_ID.test(claude) || antigravityHistorySession(claude) !== null) return null;
  return checkedOf(await readFile(findTranscript(claude, projects), "utf8"), cwd, plan);
}

/** Reads the transcripts one at a time, in the order asked, so the answer that stays is the last one asked for. */
export class DoneChecks {
  private waiting = new Set<string>();
  private last: Promise<void> = Promise.resolve();

  constructor(private opts: DoneChecksOptions) {}

  /** Reads each done session that hasn't been read since it was marked; a coordinator has no work to check. */
  look(): void {
    for (const s of this.opts.sessions()) if (s.done && !s.coordinator && s.checked === undefined) this.ask(s.id);
  }

  /** A session's turn ended: in it, a done session may have edited or run tests. */
  turnEnded(id: string): void {
    if (this.opts.sessions().some((s) => s.id === id && s.done && !s.coordinator)) this.ask(id);
  }

  private ask(id: string): void {
    if (this.waiting.has(id)) return;
    this.waiting.add(id);
    // One read that fails, or a window that can't be told, doesn't stop the reads after it.
    this.last = this.last.then(() => this.read(id)).catch((err: unknown) => this.opts.failed(id, err));
  }

  private async read(id: string): Promise<void> {
    this.waiting.delete(id);
    // Archived or marked not done while it waited its turn.
    const session = this.opts.sessions().find((s) => s.id === id && s.done);
    if (!session) return;
    if (session.provider !== undefined && session.provider !== "claude") {
      this.opts.note(id, null);
      return;
    }
    const claude = this.opts.claudeSession(id);
    const checked =
      claude === null
        ? null
        : await checkedIn(claude, session.cwd, this.opts.planFile(id), this.opts.projects).catch((err: unknown) => {
            this.opts.failed(id, err);
            return null;
          });
    this.opts.note(id, checked);
  }
}
