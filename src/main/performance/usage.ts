// Works out what each part of MoonVane and each session uses, from one look at the system's processes after another
// (plan PM1). No Electron import and it asks the system nothing, so tests give it any processes.

import type { PartName, ProcessUse, Reading, Use } from "../../shared/performance.js";

/** A process as the system tells of it. */
export interface SystemProcess {
  pid: number;
  ppid: number;
  /** When it started, in the system's own words: a pid is given out again, and the two together aren't. */
  start: string;
  /** The program's file, which the system may have cut short. */
  file: string;
  /** The seconds of a core it took so far. */
  cpuSeconds: number;
  /** The same of the processes it started that have ended, and of all theirs. */
  endedSeconds: number;
}

/** What is looked up of MoonVane's own processes only. */
export interface Looked {
  name: string;
  /** The bytes that would come free if it ended, and its share of those that forks of one program hold together. */
  memory: number;
}

/** Whose a process is, and all that it starts. */
export type Owner = { part: PartName } | { session: string };

export interface Placed {
  process: SystemProcess;
  owner: Owner;
  /** The process that started it, while that is MoonVane's too. */
  parent: Placed | null;
}

const keyOf = ({ pid, start }: SystemProcess) => `${pid} ${start}`;
const nameOf = (owner: Owner) => ("part" in owner ? `part ${owner.part}` : `session ${owner.session}`);

/**
 * What commands used that have ended has a row of its own in each part and session. Who started one didn't do its work:
 * main starts short ones, such as git, the session host those you run with `!`, and Claude Code whatever Claude runs.
 */
const ENDED: Pick<ProcessUse, "pid" | "parent" | "name" | "memory"> = {
  pid: 0,
  parent: null,
  name: "Ended commands",
  memory: 0,
};
/** The key of its seconds for the session host while sessions had it start something, beside those of the owners. */
const SESSIONS = "of the sessions";
const passedOn = (owner: Owner): Owner => ("part" in owner && owner.part === "main" ? { part: "other" } : owner);

export class Usage {
  private before: { at: number; placed: Map<string, Placed> } | null = null;

  constructor(private readonly root: number) {}

  /**
   * What each part and session uses, of the processes `place` gave. `at` is in seconds, on a clock that stands still while
   * the computer sleeps and that nobody sets. `endedIn` has a session for each process it had the session host start
   * that ended since the reading before.
   */
  read(
    at: number,
    placed: Map<string, Placed>,
    looked: ReadonlyMap<number, Looked>,
    endedIn: readonly string[],
  ): Omit<Reading, "at"> {
    const seconds = this.before && at - this.before.at;
    const { used, ended } = this.used(placed, endedIn.length > 0);
    this.before = { at, placed };

    const by = new Map<string, { owner: Owner; processes: ProcessUse[] }>();
    const add = (owner: Owner, process: ProcessUse) => {
      const its = by.get(nameOf(owner)) ?? { owner, processes: [] };
      by.set(nameOf(owner), its);
      its.processes.push(process);
    };
    for (const [key, { process, owner, parent }] of placed) {
      add(owner, {
        pid: process.pid,
        parent: parent && nameOf(parent.owner) === nameOf(owner) ? parent.process.pid : null,
        cpu: seconds ? (used.get(key) ?? 0) / seconds : null,
        // Without one it ended between the two looks.
        ...(looked.get(process.pid) ?? { name: process.file, memory: 0 }),
      });
    }
    if (seconds) for (const [owner, took] of ofEnded(ended, endedIn)) add(owner, { ...ENDED, cpu: took / seconds });
    const all = [...by.values()];
    return {
      seconds,
      parts: all.flatMap(({ owner, processes: its }) => ("part" in owner ? [{ part: owner.part, ...sum(its) }] : [])),
      sessions: all.flatMap(({ owner, processes: its }) =>
        "session" in owner ? [{ session: owner.session, ...sum(its) }] : [],
      ),
    };
  }

  /** MoonVane's processes. `owners` names those known to be somebody's; what those started is theirs. */
  place(processes: readonly SystemProcess[], owners: ReadonlyMap<number, Owner>): Map<string, Placed> {
    const byPid = new Map(processes.map((process) => [process.pid, process]));
    const placed = new Map<number, Placed | null>();
    const look = (process: SystemProcess): Placed | null => {
      const known = placed.get(process.pid);
      if (known !== undefined) return known;
      // Two looks at a table that changes meanwhile could make a ring of it.
      placed.set(process.pid, null);
      const above = process.pid === this.root ? undefined : byPid.get(process.ppid);
      const parent = above ? look(above) : null;
      const owner =
        (process.pid === this.root ? { part: "main" as const } : owners.get(process.pid)) ??
        (parent && passedOn(parent.owner)) ??
        // One that left who started it goes to the system, and stays whose it was.
        this.before?.placed.get(keyOf(process))?.owner;
      const its = owner ? { process, owner, parent } : null;
      placed.set(process.pid, its);
      return its;
    };
    return new Map(
      processes.flatMap((process) => {
        const its = look(process);
        return its ? [[keyOf(process), its]] : [];
      }),
    );
  }

  /**
   * The seconds each process took since the reading before, and those of the ones that ended, by whose they were. The
   * system adds what a process took to who started it once it has ended, all of it at once, so what earlier readings had
   * of that is taken off again. Who started one may not have asked how it ended yet: the system hasn't added it then, and
   * what is left for that process is under nothing and doesn't count. With `inSessions` what the session host started is under `SESSIONS`.
   */
  private used(placed: ReadonlyMap<string, Placed>, inSessions: boolean) {
    const before = this.before?.placed ?? new Map<string, Placed>();
    const used = new Map<string, number>();
    const under = new Map<string, number>();
    for (const [key, its] of placed) {
      const was = before.get(key)?.process;
      used.set(key, Math.max(its.process.cpuSeconds - (was?.cpuSeconds ?? 0), 0));
      under.set(key, its.process.endedSeconds - (was?.endedSeconds ?? 0));
    }
    for (const [key, { process, parent }] of before) {
      if (placed.has(key)) continue;
      let left = parent;
      while (left && !placed.has(keyOf(left.process))) left = left.parent;
      const starter = left && keyOf(left.process);
      if (starter) under.set(starter, (under.get(starter) ?? 0) - process.cpuSeconds - process.endedSeconds);
    }
    return { used, ended: byOwner(under, placed, inSessions) };
  }
}

/** The seconds of those that ended, summed for each owner of who started them. */
function byOwner(under: ReadonlyMap<string, number>, placed: ReadonlyMap<string, Placed>, inSessions: boolean) {
  const ended = new Map<string, { owner: Owner; seconds: number }>();
  for (const [starter, seconds] of under) {
    const owner = placed.get(starter)?.owner;
    if (!owner || seconds <= 0) continue;
    const theirs = passedOn(owner);
    const key = inSessions && "part" in owner && owner.part === "sessions" ? SESSIONS : nameOf(theirs);
    ended.set(key, { owner: theirs, seconds: (ended.get(key)?.seconds ?? 0) + seconds });
  }
  return ended;
}

/** Whose the ended commands were, and the seconds they took. */
function ofEnded(
  ended: ReadonlyMap<string, { owner: Owner; seconds: number }>,
  endedIn: readonly string[],
): [Owner, number][] {
  return [...ended].flatMap(([key, { owner, seconds }]): [Owner, number][] => {
    if (key !== SESSIONS) return [[owner, seconds]];
    // The system has one sum for all of them, so sessions that each had one share it alike.
    return [...new Set(endedIn)].map((session) => [
      { session },
      (seconds * endedIn.filter((one) => one === session).length) / endedIn.length,
    ]);
  });
}

function sum(processes: ProcessUse[]): Use {
  return {
    cpu: processes.some(({ cpu }) => cpu === null) ? null : processes.reduce((all, { cpu }) => all + (cpu ?? 0), 0),
    memory: processes.reduce((all, { memory }) => all + memory, 0),
    processes,
  };
}
