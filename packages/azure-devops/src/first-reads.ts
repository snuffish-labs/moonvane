// Claude's first read of teammates' pull requests (plan M3, F2b): each one waiting on you is read on its own, one at
// a time, once per push, and the reads are kept in first-reads.json in the profile. Your own pull request is read the
// same way once you open its review. A read that failed is not tried
// again for that push until you ask, or MoonVane restarts. No Electron import: main passes in how one pull request is read.

import { rename } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { type FirstRead, firstReadOf } from "./first-read.js";
import type { GroupedPull as Grouped } from "./inbox.js";
import type { FirstReadState, Pull } from "./protocol.js";

/** The reads kept, by pull request, with the head each one read. */
type Kept = Record<string, { head: string; read: FirstRead }>;

const pullKey = (p: Pull) => `${p.organization}/${p.repositoryId}/${p.id}`;

/** The window's question to Claude (plan M3 PC4), checked where it enters main: the question and the ones before it. */
export function askOf(value: unknown): { question: string; history: { question: string; answer: string }[] } {
  const { question, history } = isObject(value) ? value : {};
  if (typeof question !== "string" || question.trim() === "") throw new Error("A question to Claude needs words");
  const before = Array.isArray(history) ? history : [];
  const kept = before.filter(
    (h): h is { question: string; answer: string } =>
      isObject(h) && typeof h.question === "string" && typeof h.answer === "string",
  );
  if (kept.length !== before.length) throw new Error("A question's history is questions and answers");
  return { question: question.trim(), history: kept.map(({ question, answer }) => ({ question, answer })) };
}

async function quarantine(file: string, reason: string): Promise<Kept> {
  console.warn(`azure devops: quarantining corrupt ${file}: ${reason}`);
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
    let read: FirstRead;
    try {
      read = firstReadOf(value.read);
    } catch {
      return quarantine(file, `${file}: ${key} is not a read`);
    }
    kept[key] = { head: value.head, read };
  }
  return kept;
}

export class FirstReads {
  readonly #file: string;
  readonly #read: (pull: Grouped) => Promise<FirstRead>;
  readonly #changed: () => void;
  #kept: Kept = {};
  readonly #failed = new Map<string, { head: string; error: string }>();
  #queue: Grouped[] = [];
  #reading: { key: string; head: string } | null = null;
  /** The pull requests the last `want` named: a read that ends for one no longer named is not kept. */
  #named = new Set<string>();
  /**
   * Your own pull requests whose review you opened, and any you had read again: read like those waiting on you, at each
   * push, until sign-out.
   */
  readonly #asked = new Set<string>();

  /** `read` reads one pull request at its head; `changed` is called whenever a pull request's state changes. */
  constructor(file: string, read: (pull: Grouped) => Promise<FirstRead>, changed: () => void) {
    this.#file = file;
    this.#read = read;
    this.#changed = changed;
  }

  async load(): Promise<void> {
    this.#kept = await readKept(this.#file);
  }

  /** The state of a pull request's first read at its head, or null when none is kept or coming. */
  stateOf(p: Pull): FirstReadState | null {
    const key = pullKey(p);
    const kept = this.#kept[key];
    if (kept && kept.head === p.head) return { state: "read", read: kept.read };
    const failed = this.#failed.get(key);
    if (failed && failed.head === p.head) return { state: "failed", error: failed.error };
    if (this.#reading?.key === key && this.#reading.head === p.head) return { state: "reading" };
    return this.#queue.some((q) => pullKey(q) === key) ? { state: "queued" } : null;
  }

  /**
   * After each sync: queues the pull requests waiting on you, or changed since your review, at a head not read yet.
   * `pulls` are those Claude may read: reads of any other are forgotten (and one running now isn't kept), except in
   * organizations that failed this sync.
   */
  want(pulls: Grouped[], failedOrgs: string[]): void {
    const open = new Set(pulls.map(pullKey));
    this.#named = open;
    for (const key of Object.keys(this.#kept)) {
      if (!open.has(key) && !failedOrgs.some((org) => key.startsWith(`${org}/`))) delete this.#kept[key];
    }
    const due = (p: Grouped) => p.head !== null && !this.#settled(p);
    const asked = (p: Grouped) => this.#asked.has(pullKey(p));
    // Your own pull requests are read only once you open their review (issue 584). What you asked for goes ahead of the
    // rest, as you wait.
    this.#queue = [
      ...pulls.filter((p) => asked(p) && due(p)),
      ...pulls.filter((p) => (p.group === "waiting" || p.group === "updated") && !asked(p) && due(p)),
    ];
    this.#changed();
    this.#next();
  }

  /**
   * You opened the review of your own pull request `pull`, one Claude may read: it is read next, unless its head is read
   * already, and again at each push while MoonVane runs.
   */
  ask(pull: Grouped): void {
    this.#asked.add(pullKey(pull));
    if (pull.head === null || this.#settled(pull) || this.#queue.some((q) => pullKey(q) === pullKey(pull))) return;
    this.#queue.unshift(pull);
    this.#changed();
    this.#next();
  }

  /** Read again, for a pull request whose read failed: it is read next. */
  again(pull: Grouped): void {
    if (this.#failed.get(pullKey(pull))?.head !== pull.head) return;
    this.#failed.delete(pullKey(pull));
    this.#asked.add(pullKey(pull));
    this.#queue.unshift(pull);
    this.#changed();
    this.#next();
  }

  /** At sign-out: nothing more starts; a read already running still ends and is kept. */
  stop(): void {
    this.#queue = [];
    this.#asked.clear();
    this.#changed();
  }

  /** Read, failed or being read at its head. */
  #settled(p: Pull): boolean {
    const key = pullKey(p);
    return (
      this.#kept[key]?.head === p.head ||
      this.#failed.get(key)?.head === p.head ||
      (this.#reading?.key === key && this.#reading.head === p.head)
    );
  }

  #next(): void {
    if (this.#reading) return;
    const pull = this.#queue.shift();
    if (!pull?.head) return;
    const reading = { key: pullKey(pull), head: pull.head };
    this.#reading = reading;
    this.#changed();
    this.#read(pull)
      .then(
        async (read) => {
          // Opted out (or Claude's reading turned off) while it ran.
          if (!this.#named.has(reading.key)) return;
          this.#kept[reading.key] = { head: reading.head, read };
          await writeJsonAtomic(this.#file, this.#kept);
        },
        (err: unknown) => {
          this.#failed.set(reading.key, {
            head: reading.head,
            error: err instanceof Error ? err.message : String(err),
          });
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
