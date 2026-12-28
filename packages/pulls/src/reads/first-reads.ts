// Claude's first read of teammates' pull requests (plan M3, F2b): each one waiting on you is read on its own, one at
// a time in about the order the list shows them, once per push, and the reads are kept in first-reads.json in the
// profile. Your own pull request is read the same way once you open its review. A read that failed is not tried
// again for that push until you ask, or MoonVane restarts. No Electron import: main passes in how one pull request is read.

import { rename } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import type { GroupedPull as Grouped } from "../inbox/inbox.js";
import { byBot, type FirstReadState, type Pull, type ReadSoFar } from "../protocol.js";
import { type ChapterAt, firstOnLine, NOT_YET, type Parts, partsOf } from "./big-read.js";
import { mostSeen } from "./changes.js";
import type { Progress } from "./code-reads.js";
import { type FirstRead, firstReadOf, type Missed } from "./first-read.js";

/**
 * The reads kept, by pull request, with the head each one read, and what a big one that missed a chapter found, so Read
 * again asks only for the rest.
 */
type Kept = Record<string, { head: string; read: FirstRead; parts?: Parts }>;

const pullKey = (p: Pull) => `${p.organization}/${p.repositoryId}/${p.id}`;

/**
 * Where the list has a pull request, near enough to read in its order: `byNext` in the window also weighs builds,
 * votes and stacks.
 */
function placeOf(p: Grouped): number {
  if (p.draft) return 3;
  if (byBot(p)) return 4;
  if (p.askedAs !== p.me) return 2;
  return p.group === "updated" ? 0 : 1;
}

const inListOrder = (a: Grouped, b: Grouped) =>
  placeOf(a) - placeOf(b) || Date.parse(a.created) - Date.parse(b.created) || a.id - b.id;

async function quarantine(file: string, reason: string): Promise<Kept> {
  console.warn(`pull requests: quarantining corrupt ${file}: ${reason}`);
  await rename(file, `${file}.corrupt`).catch(() => undefined);
  return {};
}

async function readKept(file: string): Promise<Kept> {
  let data: unknown;
  try {
    data = await readJsonFile(file);
  } catch (err) {
    if (err instanceof Error && "code" in err) throw err;
    return quarantine(file, err instanceof Error ? err.message : String(err));
  }
  if (data === undefined) return {};
  if (!isObject(data)) return quarantine(file, `${file} is not an object`);
  const kept: Kept = {};
  for (const [key, value] of Object.entries(data)) {
    if (!isObject(value) || typeof value.head !== "string") {
      return quarantine(file, `${file}: ${key} is not a read`);
    }
    try {
      const parts = partsOf(value.parts);
      kept[key] = { head: value.head, read: firstReadOf(value.read), ...(parts && { parts }) };
    } catch {
      return quarantine(file, `${file}: ${key} is not a read`);
    }
  }
  return kept;
}

/** What a big read has so far. `at` is where it is with each chapter; `error` is why it ended, for those it never got to. */
function soFar({ order, chapters, reads }: Parts, at: ChapterAt[], error: string): ReadSoFar {
  const done = reads.flatMap((r) => ("error" in r ? [] : [r]));
  const missed = at.flatMap((where, chapter) => {
    const part = reads[chapter];
    if (where !== "missed") return [];
    return [{ chapter, why: part && "error" in part && part.error !== NOT_YET ? part.error : error }];
  });
  return {
    order,
    chapters,
    comments: done.flatMap((r) => r.comments),
    seen: mostSeen(done.map((r) => r.seen)),
    ...(missed.length > 0 && { missed }),
    at,
  };
}

/** Where a big read is with each chapter when it doesn't run: `left` is said of those it hasn't read. */
const atOf = ({ chapters, reads }: Parts, left: ChapterAt) =>
  chapters.map((_, i): ChapterAt => {
    const part = reads[i];
    return part && !("error" in part) ? "read" : left;
  });

/** Whether a kept read has the chapters of `parts`: a pull request with another target is split anew. */
const isSplitAs = (read: FirstRead, { chapters }: Parts) =>
  JSON.stringify(read.chapters?.map((c) => c.paths)) === JSON.stringify(chapters.map((c) => c.paths));

/** A kept read with what was read since of the chapters it missed. */
function withRest({ missed: _, ...read }: FirstRead, so: ReadSoFar, missed: Missed[] | undefined): FirstRead {
  return {
    ...read,
    comments: [...read.comments, ...so.comments].filter(firstOnLine),
    seen: mostSeen([read.seen ?? {}, so.seen ?? {}]),
    ...(missed && { missed }),
  };
}

/** A kept read whose missed chapters were tried again, and failed again or with the whole ask: they say why now. */
function missedAgain(read: FirstRead, parts: Parts | undefined, error: string): FirstRead {
  if (!parts || !isSplitAs(read, parts))
    return { ...read, missed: (read.missed ?? []).map(({ chapter }) => ({ chapter, why: error })) };
  const so = soFar(parts, atOf(parts, "missed"), error);
  const missed = (read.missed ?? []).map(
    ({ chapter }): Missed => so.missed?.find((m) => m.chapter === chapter) ?? { chapter, why: error, alone: true },
  );
  return withRest(read, so, missed);
}

export class FirstReads {
  readonly #file: string;
  readonly #read: (pull: Grouped, progress: Progress) => Promise<FirstRead>;
  readonly #changed: () => void;
  #kept: Kept = {};
  readonly #failed = new Map<string, { head: string; error: string }>();
  /** How far the big reads that aren't whole yet have come, so Read again goes on from there. */
  readonly #parts = new Map<string, { head: string; parts: Parts }>();
  /** Those whose kept read missed a chapter, and whose rest you asked for. */
  readonly #rest = new Set<string>();
  #queue: Grouped[] = [];
  /** The one read now; `at` is where a big one is with each chapter, null before it is split. */
  #reading: { key: string; head: string; at: ChapterAt[] | null } | null = null;
  /** The pull requests the last `want` named: a read that ends for one no longer named is not kept. */
  #named = new Set<string>();
  /**
   * Your own pull requests whose review you opened, and any you had read again: read like those waiting on you, at each
   * push, until sign-out.
   */
  readonly #asked = new Set<string>();
  /** Those in line that you opened, the latest first: they stay ahead when a sync makes the line anew. */
  #ahead: string[] = [];

  /** `read` reads one pull request at its head; `changed` is called whenever a pull request's state changes. */
  constructor(file: string, read: (pull: Grouped, progress: Progress) => Promise<FirstRead>, changed: () => void) {
    this.#file = file;
    this.#read = read;
    this.#changed = changed;
  }

  async load(): Promise<void> {
    this.#kept = await readKept(this.#file);
    for (const [key, { head, parts }] of Object.entries(this.#kept)) if (parts) this.#parts.set(key, { head, parts });
  }

  /** The state of a pull request's first read at its head, or null when none is kept or coming. */
  stateOf(p: Pull): FirstReadState | null {
    const key = pullKey(p);
    const kept = this.#kept[key];
    if (kept && kept.head === p.head) return this.#keptState(p, kept.read);
    const failed = this.#failed.get(key);
    const parts = this.#partsAt(p);
    if (failed && failed.head === p.head) {
      const so = parts && soFar(parts, atOf(parts, "missed"), failed.error);
      return { state: "failed", error: failed.error, ...(so && { so }) };
    }
    const isRead = this.#isRead(p);
    if (!isRead && !this.#inLine(p)) return null;
    const so = parts && soFar(parts, (isRead && this.#reading?.at) || atOf(parts, "in line"), NOT_YET);
    return { state: isRead ? "reading" : "queued", ...(so && { so }) };
  }

  /** How far a big read of a pull request has come at its head. */
  #partsAt(p: Pull): Parts | undefined {
    const came = this.#parts.get(pullKey(p));
    return came && came.head === p.head ? came.parts : undefined;
  }

  #isRead(p: Pull): boolean {
    return this.#reading?.key === pullKey(p) && this.#reading.head === p.head;
  }

  /** A kept read, with where Claude is with the chapters it missed, and what it has of them, while those are read or in line. */
  #keptState(p: Pull, read: FirstRead): FirstReadState {
    const isRead = this.#isRead(p);
    const parts = this.#partsAt(p);
    if (!parts || (!isRead && !this.#inLine(p))) return { state: "read", read };
    const so = soFar(parts, (isRead && this.#reading?.at) || atOf(parts, "in line"), NOT_YET);
    // Split anew, so the kept read's chapters are not the ones that are read.
    if (!isSplitAs(read, parts)) return { state: "reading", so };
    return { state: "read", read: withRest(read, so, so.missed), rest: so.at };
  }

  /**
   * After each sync: queues the pull requests waiting on you, or changed since your review, at a head not read yet.
   * `pulls` are those Claude may read: reads of any other are forgotten (and one running now isn't kept), except in
   * organizations that failed this sync.
   */
  want(pulls: Grouped[], failedOrgs: string[]): void {
    const open = new Set(pulls.map(pullKey));
    this.#named = open;
    const gone = (key: string) => !open.has(key) && !failedOrgs.some((org) => key.startsWith(`${org}/`));
    for (const key of Object.keys(this.#kept)) if (gone(key)) delete this.#kept[key];
    for (const key of this.#parts.keys()) if (gone(key)) this.#parts.delete(key);
    const due = (p: Grouped) => p.head !== null && !this.#settled(p);
    const asked = (p: Grouped) => this.#asked.has(pullKey(p));
    // Your own pull requests are read only once you open their review (issue 584). What you opened or asked for goes
    // ahead of the rest, as you wait.
    const wanted = pulls
      .filter((p) => due(p) && (asked(p) || p.group === "waiting" || p.group === "updated"))
      .sort(inListOrder);
    const ahead = this.#ahead.flatMap((key) => wanted.filter((p) => pullKey(p) === key));
    const rest = wanted.filter((p) => !ahead.includes(p));
    // One this sync couldn't tell about keeps its place for the next.
    const untold = (key: string) =>
      failedOrgs.some((org) => key.startsWith(`${org}/`)) || pulls.some((p) => p.head === null && pullKey(p) === key);
    this.#ahead = this.#ahead.filter((key) => untold(key) || ahead.some((p) => pullKey(p) === key));
    this.#queue = [...ahead, ...rest.filter(asked), ...rest.filter((p) => !asked(p))];
    this.#changed();
    this.#next();
  }

  /**
   * You opened the review of your own pull request `pull`, one Claude may read: it is read next, unless its head is read
   * already, and again at each push while MoonVane runs.
   */
  ask(pull: Grouped): void {
    this.#asked.add(pullKey(pull));
    // The review asks again at each push, which is no reason to pass one you opened since.
    if (pull.head === null || this.#settled(pull) || this.#inLine(pull)) return;
    this.#readNext(pull);
  }

  /** The same, once the next `want` says where its branch is now. */
  askLater(pull: Grouped): void {
    this.#asked.add(pullKey(pull));
  }

  /** You opened the review of a teammate's pull request: it is read next when it is in line, and else as it was. */
  opened(pull: Grouped): void {
    if (this.#inLine(pull)) this.#readNext(pull);
  }

  /** Read again, for a pull request whose read failed or missed a chapter: it is read next, from where it got. */
  again(pull: Grouped): void {
    const key = pullKey(pull);
    const kept = this.#kept[key];
    if (kept?.head === pull.head && kept.read.missed) this.#rest.add(key);
    else if (this.#failed.get(key)?.head !== pull.head) return;
    this.#failed.delete(key);
    this.#asked.add(key);
    this.#readNext(pull);
  }

  /** At sign-out: nothing more starts; a read already running still ends and is kept. */
  stop(): void {
    this.#queue = [];
    this.#asked.clear();
    this.#rest.clear();
    this.#ahead = [];
    this.#changed();
  }

  /** Read, failed or being read at its head. */
  #settled(p: Pull): boolean {
    const key = pullKey(p);
    if (this.#isRead(p)) return true;
    if (this.#kept[key]?.head === p.head) return !this.#rest.has(key);
    return this.#failed.get(key)?.head === p.head;
  }

  #inLine(p: Pull): boolean {
    return this.#queue.some((q) => pullKey(q) === pullKey(p));
  }

  /** Puts a pull request first in line, also when it is in line already. */
  #readNext(pull: Grouped): void {
    const key = pullKey(pull);
    this.#ahead = [key, ...this.#ahead.filter((k) => k !== key)];
    this.#queue = [pull, ...this.#queue.filter((q) => pullKey(q) !== key)];
    this.#changed();
    this.#next();
  }

  #next(): void {
    if (this.#reading) return;
    const pull = this.#queue.shift();
    if (!pull?.head) return;
    const reading: { key: string; head: string; at: ChapterAt[] | null } = {
      key: pullKey(pull),
      head: pull.head,
      at: null,
    };
    this.#ahead = this.#ahead.filter((key) => key !== reading.key);
    this.#rest.delete(reading.key);
    this.#reading = reading;
    this.#changed();
    const came = this.#parts.get(reading.key);
    const progress: Progress = {
      from: came?.head === reading.head ? came.parts : null,
      keep: (parts, at) => {
        this.#parts.set(reading.key, { head: reading.head, parts });
        reading.at = at;
        this.#changed();
      },
    };
    this.#read(pull, progress)
      .then(
        async (read) => {
          // Opted out (or Claude's reading turned off) while it ran.
          if (!this.#named.has(reading.key)) return;
          const parts = read.missed ? this.#parts.get(reading.key)?.parts : undefined;
          if (!parts) this.#parts.delete(reading.key);
          this.#kept[reading.key] = { head: reading.head, read, ...(parts && { parts }) };
          await writeJsonAtomic(this.#file, this.#kept);
        },
        async (err: unknown) => {
          // Turned off while it was cloned: once on again, it is read as if it never was.
          if (!this.#named.has(reading.key)) return;
          const error = err instanceof Error ? err.message : String(err);
          const kept = this.#kept[reading.key];
          if (kept?.head !== reading.head || !kept.read.missed) {
            this.#failed.set(reading.key, { head: reading.head, error });
            return;
          }
          // What it had stays, and what was read this time isn't asked again, also after a restart.
          const parts = this.#parts.get(reading.key)?.parts;
          const read = missedAgain(kept.read, parts, error);
          this.#kept[reading.key] = { head: reading.head, read, ...(parts && { parts }) };
          await writeJsonAtomic(this.#file, this.#kept);
        },
      )
      .catch((err: unknown) => {
        this.#failed.set(reading.key, { head: reading.head, error: `The read could not be kept: ${String(err)}` });
      })
      .finally(() => {
        this.#reading = null;
        this.#changed();
        this.#next();
      });
  }
}
