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
  /** The bytes that would come free if it ended: what it shares with other processes isn't in it. */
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
  /** How much of that it worked. The rest it waited, such as for a disk. */
  busyMs: number;
  /** What it did for most of it, where that is known: a channel main answered, or a script of the window's. */
  doing: string | null;
}
