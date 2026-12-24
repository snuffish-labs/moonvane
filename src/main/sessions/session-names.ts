// Names each session's sidebar row after what its Claude Code session is about, read from the transcript. No Electron
// import, so tests drive it directly.

import type { HostMsg } from "@moonvane/core/protocol";

type SessionNamesOptions = {
  /** The Claude Code session a session goes on with; null before its first turn. */
  claudeSession: (id: string) => string | null;
  /** What a session's Claude Code session is about; null while it has no title. */
  read: (id: string, claude: string) => Promise<string | null>;
  note: (id: string, task: string) => void;
  failed: (id: string, err: unknown) => void;
};

export class SessionNames {
  /** Counts each session's reads and starts, so only the newest read names it. */
  private newest = new Map<string, number>();

  constructor(private opts: SessionNamesOptions) {}

  /** A session's process started: a read from before is out of date. */
  started(id: string): void {
    this.next(id);
  }

  private next(id: string): number {
    const n = (this.newest.get(id) ?? 0) + 1;
    this.newest.set(id, n);
    return n;
  }

  /** A resumed session says its id only at its next turn, so `ready` names it until then. */
  heard(id: string, msg: HostMsg): void {
    if (msg.type !== "ready" && msg.type !== "session" && msg.type !== "spent") return;
    const claude = this.opts.claudeSession(id);
    if (!claude) return;
    const n = this.next(id);
    this.opts.read(id, claude).then(
      (task) => {
        if (task && this.newest.get(id) === n) this.opts.note(id, task);
      },
      (err: unknown) => this.opts.failed(id, err),
    );
  }

  /** Forgets the sessions that left the list. */
  prune(open: ReadonlySet<string>): void {
    for (const id of this.newest.keys()) if (!open.has(id)) this.newest.delete(id);
  }
}
