// MoonVane's sessions (plan step 2a, decision 0031): each one is a vc session hosted through `SessionPool`, started,
// stopped and restarted here. Owns the single-parse `HostMsg` seam and stale-child guard; no Electron import, so tests
// drive it directly.

import { type HostMsg, hostMsgOf, type MainMsg, type PermissionMode } from "@moonvane/core/protocol";
import type { HandoffLink } from "./handoffs.js";

/** A session as saved in `open-sessions.json` and passed to `Sessions.bringBack` on the next launch. */
export type OpenSession = {
  cwd: string;
  /** The Claude Code session to go on with; null when it never got one, so it starts afresh in `cwd`. */
  resume: string | null;
  mode: PermissionMode | null;
  /** The model it was started on; null is the user's own. */
  model: string | null;
  /** The name the user gave it; null names it after what it is about, else its folder. */
  title: string | null;
  /** The handoff it started from (plan M4, HO1d); null for any other start. */
  handoff: HandoffLink | null;
  /** The user marked its work finished (Mark done). */
  done: boolean;
};

export type SessionInfo = {
  id: string;
  /** The folder Claude Code works in. */
  cwd: string;
  /** The name the user gave it (Rename, ⌘R); absent, the window names it after what it is about, or its folder. */
  title?: string;
  /** What it is about, as Claude Code names its session (title, summary or first prompt); absent until it has one. */
  task?: string;
  state: "starting" | "running" | "stopped";
  /** When its process last started, in ms since the epoch. */
  startedAt: number;
  /** How the process last ended; absent while it runs. */
  exitCode?: number;
  /** Why it stopped, when it was not asked to: the end of its stderr. */
  error?: string;
  /** The handoff it started from (plan M4, HO1d), kept across restarts and launches. */
  handoff?: HandoffLink;
  /** The user marked its work finished (Mark done, ⌘D), kept across restarts and launches; absent until then. */
  done?: true;
};

/** How a session's process starts: going on with `resume`, or from a copy of `from`, in `mode` (null: the default). */
export type SessionStart = {
  resume: string | null;
  mode: PermissionMode | null;
  /** The model it starts on (a Claude Code alias); null is the user's own. */
  model: string | null;
  from: string | null;
};

/** The part of a session host process `Sessions` uses (a `SessionPool` handle or a test fake). */
export type SessionProcess = {
  readonly pid?: number | undefined;
  readonly stdout: NodeJS.ReadableStream | null;
  readonly stderr: NodeJS.ReadableStream | null;
  postMessage(msg: MainMsg, transfer?: unknown[]): void;
  on(event: "message", fn: (data: unknown) => void): unknown;
  on(event: "exit", fn: (code: number) => void): unknown;
  kill(): boolean;
};

export type SessionEvents = {
  /** Its process was forked: main clears lingering cards and follows its log here, before the first message. */
  forked(id: string, child: SessionProcess): void;
  /** A valid message from the session's active host, parsed once at the seam. */
  message?(id: string, msg: HostMsg): void;
  /** A payload from the session's active host that didn't parse as a `HostMsg`. */
  badMessage?(id: string, data: unknown): void;
  /** The session's active host process exited (stopped, archived, restarted, timed out or died). */
  exited?(id: string): void;
  /** The list after every change of any session, also when one learns its Claude Code session (see `open`). */
  changed(list: SessionInfo[]): void;
  /** A running session's process ended without being asked to. One that ends while starting fails `start` instead. */
  died(info: SessionInfo): void;
};

/**
 * `resume`: the Claude Code session its process last ran, which a restart resumes; null until it has one. `mode`: the
 * permission mode it was started in, kept for restarts; null is the user's default.
 */
type Entry = {
  info: SessionInfo;
  child: SessionProcess | null;
  stopping: boolean;
  resume: string | null;
  /** History's Continue in a new session: the Claude Code session it starts from, until it has its own. */
  from: string | null;
  mode: PermissionMode | null;
  /** The model it starts on, until it has a Claude Code session of its own; null is the user's own. */
  model: string | null;
};

/** A session's `title` field: none for a blank name, which leaves the folder's. */
function titled(title: string | null): { title?: string } {
  const t = title?.trim();
  return t ? { title: t } : {};
}

/** A session's `done` field: none while it isn't. */
function marked(done: boolean): { done?: true } {
  return done ? { done } : {};
}

/** Why a session's start failed: it was stopped (archived) on purpose, or its process ended with `stderr`. */
function notReady(id: string, stopped: boolean, stderr: string, code: number): Error {
  if (stopped) return new Error(`Session ${id} was stopped before it was ready`);
  return new Error(stderr.trim() || `session host exited (${code}) before it was ready`);
}

/** Characters of a process's stderr kept to explain why it stopped. */
const ERROR_TAIL = 2000;

/** How long a session's process has to say it is ready before it is stopped and its start fails. */
export const READY_MS = 60_000;

export class Sessions {
  private entries = new Map<string, Entry>();
  private nextId = 1;
  private batching = false;

  constructor(
    /** Forks a session's process in `cwd`; with `resume`, that Claude Code session goes on in place. */
    private fork: (cwd: string, start: SessionStart, id: string) => SessionProcess,
    private events: SessionEvents,
  ) {}

  list(): SessionInfo[] {
    return [...this.entries.values()].map((e) => ({ ...e.info }));
  }

  /** Sends a control message to a running session's host; false when the session is absent or not running. */
  send(id: string, msg: Exclude<MainMsg, { type: "tab" }>): boolean {
    const entry = this.entries.get(id);
    if (entry?.info.state !== "running" || !entry.child) return false;
    entry.child.postMessage(msg);
    return true;
  }

  /** Hands a window tab port to a running session's host; false when the session is absent or not running. */
  connectTab(id: string, port: unknown): boolean {
    const entry = this.entries.get(id);
    if (entry?.info.state !== "running" || !entry.child) return false;
    entry.child.postMessage({ type: "tab" }, [port]);
    return true;
  }

  /**
   * Starts a session in `cwd`, in `mode` and on `model` or the user's own (null), going on with the Claude Code
   * session `resume` when given, and linked to the `handoff` it started from; resolves with its id once it is ready,
   * rejects if its process ends first or isn't ready within `READY_MS`, which stops it.
   */
  start(
    cwd: string,
    mode: PermissionMode | null,
    resume: string | null = null,
    title: string | null = null,
    model: string | null = null,
    handoff: HandoffLink | null = null,
  ): Promise<string> {
    return this.begin(cwd, { mode, model }, resume, null, title, handoff, false).ready;
  }

  /**
   * Starts again the sessions `open` listed when MoonVane last ran, without waiting for them: registers and spawns
   * every entry before emitting one `changed` event, answering at once with each one's id and folder and `ready`,
   * which resolves once it is ready and rejects as `start` does.
   */
  bringBack(saved: OpenSession[]): { id: string; cwd: string; ready: Promise<string> }[] {
    if (saved.length === 0) return [];
    const batch = saved.map((s) => this.register(s.cwd, s, s.resume, null, s.title, s.handoff, s.done));
    this.batching = true;
    try {
      return batch.map((entry) => ({
        id: entry.info.id,
        cwd: entry.info.cwd,
        ready: this.spawn(entry).then(() => entry.info.id),
      }));
    } finally {
      this.batching = false;
      this.changed();
    }
  }

  /**
   * History's Continue in a new session: a new session in `cwd` that starts with a copy of the Claude Code session
   * `from`'s conversation and goes on as a session of its own, leaving `from` as it was.
   */
  continueFrom(cwd: string, from: string): Promise<string> {
    return this.begin(cwd, { mode: null, model: null }, null, from, null, null, false).ready;
  }

  private register(
    cwd: string,
    { mode, model }: Pick<SessionStart, "mode" | "model">,
    resume: string | null,
    from: string | null,
    title: string | null,
    handoff: HandoffLink | null,
    done: boolean,
  ): Entry {
    const id = String(this.nextId++);
    const entry: Entry = {
      info: {
        id,
        cwd,
        state: "starting",
        startedAt: 0,
        ...titled(title),
        ...(handoff ? { handoff } : {}),
        ...marked(done),
      },
      child: null,
      stopping: false,
      resume,
      from,
      mode,
      model,
    };
    this.entries.set(id, entry);
    return entry;
  }

  private begin(
    cwd: string,
    start: Pick<SessionStart, "mode" | "model">,
    resume: string | null,
    from: string | null,
    title: string | null,
    handoff: HandoffLink | null,
    done: boolean,
  ): { id: string; ready: Promise<string> } {
    const entry = this.register(cwd, start, resume, from, title, handoff, done);
    return { id: entry.info.id, ready: this.spawn(entry).then(() => entry.info.id) };
  }

  /** The sessions a launch would bring back: starting, running, or stopped unexpectedly (crashed). */
  open(): OpenSession[] {
    return this.opened().map((e) => ({
      cwd: e.info.cwd,
      resume: e.resume,
      mode: e.mode,
      model: e.model,
      title: e.info.title ?? null,
      handoff: e.info.handoff ?? null,
      done: e.info.done === true,
    }));
  }

  /** The ids of the sessions `open` lists, in its order, so the saved workspaces can name them by place. */
  openIds(): string[] {
    return this.opened().map((e) => e.info.id);
  }

  /**
   * The entries a launch would bring back, in the list's order: `open` and `openIds` both read them.
   * Crashed sessions (`!stopping`) stay open so an unexpected pool exit does not wipe `open-sessions.json`.
   */
  private opened(): Entry[] {
    return [...this.entries.values()].filter((e) => e.info.state !== "stopped" || !e.stopping);
  }

  /** The Claude Code session a session goes on with; null until its first turn has made one. */
  claudeSession(id: string): string | null {
    return this.entry(id).resume;
  }

  /** Names a session; a blank name gives it back its folder's. */
  rename(id: string, title: string): void {
    const entry = this.entry(id);
    const { title: _old, ...info } = entry.info;
    entry.info = { ...info, ...titled(title) };
    this.changed();
  }

  /** Mark done (⌘D) and Mark not done: whether the session's work is finished. It keeps running either way. */
  markDone(id: string, done: boolean): void {
    const entry = this.entry(id);
    const { done: _old, ...info } = entry.info;
    entry.info = { ...info, ...marked(done) };
    this.changed();
  }

  /** Says what a session is about, as Claude Code's session for it is named now; a gone session is left be. */
  describe(id: string, task: string): void {
    const entry = this.entries.get(id);
    if (!entry || entry.info.task === task) return;
    entry.info = { ...entry.info, task };
    this.changed();
  }

  /**
   * Archive (⌘⌫): ends a session's process and takes it out of the list. Its conversation stays in Claude Code's
   * history, so History can reopen it. Resolves once it has left the list.
   */
  async archive(id: string): Promise<void> {
    const entry = this.entry(id);
    if (entry.child) await this.stop(id);
    this.entries.delete(id);
    // A restart waiting on the same exit may have forked again first; that process goes too.
    entry.stopping = true;
    entry.child?.kill();
    this.changed();
  }

  /**
   * History's Reopen: the session already going on with the Claude Code session `resume` (started again if it
   * stopped), or a new one resuming it in `cwd`. Resolves with its id once it runs.
   */
  async reopen(cwd: string, resume: string): Promise<string> {
    const entry = [...this.entries.values()].find((e) => e.resume === resume);
    if (!entry) return this.start(cwd, null, resume);
    if (entry.info.state === "stopped") await this.restart(entry.info.id);
    return entry.info.id;
  }

  /** Ends a session's process; it stays in the list as stopped. Resolves once the process has exited. */
  stop(id: string): Promise<void> {
    const entry = this.entry(id);
    const child = entry.child;
    if (!child) {
      if (!entry.stopping) {
        entry.stopping = true;
        this.changed();
      }
      return Promise.resolve();
    }
    entry.stopping = true;
    const exited = new Promise<void>((resolve) => child.on("exit", () => resolve()));
    child.kill();
    return exited;
  }

  /**
   * Stops a session if it runs and starts it again in the same folder, under the same id. Its conversation goes on
   * where it was, also after its process died (plan 7b).
   */
  async restart(id: string): Promise<void> {
    const entry = this.entry(id);
    if (entry.child) await this.stop(id);
    if (this.entries.get(id) !== entry) throw new Error(`Session ${id} was archived`);
    await this.spawn(entry);
  }

  /** Ends every process without waiting, for quitting the app. */
  stopAll(): void {
    for (const entry of this.entries.values()) {
      entry.stopping = true;
      entry.child?.kill();
    }
  }

  private entry(id: string): Entry {
    const entry = this.entries.get(id);
    if (!entry) throw new Error(`No session ${id}`);
    return entry;
  }

  private spawn(entry: Entry): Promise<void> {
    const { id, cwd, title, task, handoff, done } = entry.info;
    entry.stopping = false;
    entry.info = {
      id,
      cwd,
      state: "starting",
      startedAt: Date.now(),
      ...titled(title ?? null),
      ...(task === undefined ? {} : { task }),
      ...(handoff === undefined ? {} : { handoff }),
      ...marked(done === true),
    };
    let child: SessionProcess;
    try {
      // Once it has a session of its own, a restart resumes that, not the one it started from.
      child = this.fork(
        cwd,
        {
          resume: entry.resume,
          mode: entry.mode,
          model: entry.model,
          from: entry.resume ? null : entry.from,
        },
        id,
      );
    } catch (err) {
      entry.info = { ...entry.info, state: "stopped", error: err instanceof Error ? err.message : String(err) };
      this.changed();
      return Promise.reject(err);
    }
    entry.child = child;
    this.events.forked(id, child);
    this.changed();
    let err = "";
    child.stderr?.on("data", (d: Buffer | string) => {
      err = (err + d.toString()).slice(-ERROR_TAIL);
    });
    return new Promise((resolve, reject) => {
      // A host that hangs without exiting would otherwise keep its start, and the launch waiting on it, forever. It
      // keeps its process until that exits, so a restart waits for it rather than running two on one conversation.
      let late: string | null = null;
      const timer = setTimeout(() => {
        late = `vc didn't say it was ready within ${READY_MS / 1000} s, so MoonVane stopped it`;
        entry.info = { ...entry.info, state: "stopped", error: late };
        // Stopped on purpose, so its exit keeps this error.
        entry.stopping = true;
        child.kill();
        this.changed();
        reject(new Error(late));
      }, READY_MS);
      child.on("message", (data) =>
        this.onHostMessage(entry, child, data, () => {
          if (late !== null || entry.info.state !== "starting") return;
          clearTimeout(timer);
          entry.info = { ...entry.info, state: "running" };
          this.changed();
          resolve();
        }),
      );
      child.on("exit", (code) => {
        if (entry.child !== child) return;
        clearTimeout(timer);
        const wasReady = entry.info.state === "running";
        entry.child = null;
        entry.info = { ...entry.info, state: "stopped", exitCode: code };
        if (!entry.stopping) entry.info.error = err.trim() || `vc exited (${code})`;
        this.changed();
        this.events.exited?.(id);
        if (!wasReady) reject(notReady(id, entry.stopping, err, code));
        else if (!entry.stopping) this.events.died({ ...entry.info });
      });
    });
  }

  private onHostMessage(entry: Entry, child: SessionProcess, data: unknown, onReady: () => void): void {
    const { id } = entry.info;
    if (this.entries.get(id) !== entry || entry.child !== child) return;
    const msg = hostMsgOf(data);
    if (!msg) {
      this.events.badMessage?.(id, data);
      return;
    }
    // A change too, though the list looks the same: main saves which Claude Code session to resume.
    if (msg.type === "session" && msg.id !== entry.resume) {
      entry.resume = msg.id;
      // Rewound to before its first message, it starts afresh rather than from the copy it began as.
      if (msg.id === null) entry.from = null;
      // The sheet's model only starts it: the session menu may change it later, which main doesn't see.
      entry.model = null;
      this.changed();
    }
    if (msg.type === "ready") {
      onReady();
      if (entry.info.state !== "running") return;
    }
    this.events.message?.(id, msg);
  }

  private changed(): void {
    if (this.batching) return;
    this.events.changed(this.list());
  }
}
