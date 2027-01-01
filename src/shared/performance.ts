// What MoonVane uses of the computer (plan PM), as main reads it and the window shows it.

/** The app's own parts. `sessions` is the host that all sessions share (decision 0030), so no session has its part. */
export type PartName =
  "main" | "window" | "graphics" | "sessions" | "drawings" | "sync" | "reads" | "terminals" | "other";

export interface ProcessUse {
  pid: number;
  /** The process that started it; null where that isn't shown with it. */
  parent: number | null;
  name: string;
  /** How much of one core it used since the reading before, 1 for a whole one; null at the first reading. */
  cpu: number | null;
  /** The bytes that would come free if it ended, and its share of those that forks of one program hold together. */
  memory: number;
}

export interface Use {
  cpu: number | null;
  memory: number;
  processes: ProcessUse[];
}

export interface Reading {
  at: number;
  /** How long the CPU numbers cover, without the time the computer slept; null at the first reading. */
  seconds: number | null;
  parts: (Use & { part: PartName })[];
  /** What each session started: its Claude Code, its terminals, its app, and all that those started. */
  sessions: (Use & {
    /** Its link, which stays its own over a restart. */
    session: string;
  })[];
}

/** MoonVane stood still long enough to feel it. */
export interface SlowMoment {
  /** When it began. */
  at: number;
  /** Main holds everything up, the window only itself. */
  where: "main" | "window";
  ms: number;
  /**
   * How much of that it worked. The rest it waited, such as for a disk. The window worked at least this much: Chromium
   * counts what each task took over 50 ms.
   */
  busyMs: number;
  /** What it did for most of it, where that is known: a channel main answered, or a script of the window's. */
  doing: string | null;
}

export interface Used {
  /** How much of one core, 1 for a whole one. */
  cpu: number;
  mb: number;
}

/** What each part used, each session by its link, and their processes. */
export interface UsedBy {
  parts: Record<string, Used>;
  sessions: Record<string, Used>;
  processes: (Used & {
    of: string;
    name: string;
    /** Live process id, present on `now()` snapshots and omitted from compact history lines. */
    pid?: number;
    /** True when this is a live child process of a session that MoonVane may stop safely. */
    stoppable?: true;
  })[];
}

export type WarningKind = "cpu" | "memory";

/** A session child process whose CPU stayed high or memory kept growing across readings. */
export interface PerformanceWarning {
  /** Session link (`Reading["sessions"][number]["session"]`). */
  session: string;
  pid: number;
  name: string;
  kind: WarningKind;
  /** Current CPU cores used (1 = 100%). */
  cpu: number;
  /** Current memory in MB. */
  mb: number;
  /** How long the process has stayed over the threshold, in ms. */
  forMs: number;
}

/** A row's use over time: the most of it in each step, and null for a step that has no reading of it. */
export type Lane = (Used | null)[];

/** What the record says of a stretch of time, in steps that a lane has room for. */
export interface Timeline {
  from: number;
  /** How long a step is, in ms. */
  step: number;
  /** How many each lane has. The last one is now. */
  steps: number;
  parts: Record<string, Lane>;
  sessions: Record<string, Lane>;
  /** By part or session, then by the process's name. Only what used something to speak of was written down. */
  processes: Record<string, Record<string, Lane>>;
  /** Oldest first. */
  slow: SlowMoment[];
}

export const SPANS = ["10 minutes", "Today", "7 days"] as const;
export type Span = (typeof SPANS)[number];

/** What a session that improves MoonVane starts from. */
export interface ImproveStart {
  /** The user's own checkout of MoonVane. */
  checkout: string;
  /** A file with the readings asked for, and the record's folder it is in. */
  readings: string;
  folder: string;
}

export interface PerformanceBridge {
  timeline(span: Span): Promise<Timeline>;
  /** What is used right now, counted since this was asked last or over a second. */
  now(): Promise<UsedBy>;
  /** Writes the readings between two times to a file of their own; rejects with why no session can start from them. */
  improve(from: number, to: number): Promise<ImproveStart>;
  /** The last hour, now and after each reading. */
  hour(fn: (hour: Timeline) => void, onError: (err: Error) => void): () => void;
  /** Active high-usage warnings on session child processes, now and on each change. */
  warnings(fn: (warnings: PerformanceWarning[]) => void, onError: (err: Error) => void): () => void;
  /** Stops a live child process owned by a session (SIGTERM). */
  stopProcess(session: string, pid: number): Promise<void>;
  /** Calls `fn` when the user clicks a high-usage OS notification to open Performance. */
  onOpen(fn: () => void): () => void;
}
