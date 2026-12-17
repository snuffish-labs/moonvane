// Claude's first read of teammates' pull requests (plan M3, F2b): each one waiting on you is read on its own, one at
// a time, once per push, and the reads are kept in first-reads.json in the profile. Your own pull request is read the
// same way once you open its review. A read that failed is not tried
// again for that push until Klådler restarts. No Electron import: main passes in how one pull request is read.

import {
  type Chapter,
  type FirstRead,
  type FirstReadReply,
  pictureOf,
  type SuggestedComment,
  signalsOf,
} from "@kladler/core/first-read";
import { isObject, readJsonFile, writeJsonAtomic } from "@kladler/core/json-file";
import { NEXT_STEPS, type PullAskReply, type ThreadNote, type ThreadSuggestion } from "@kladler/core/pull-ask";
import type { GroupedPull as Grouped } from "./inbox.js";
import type { FirstReadState, Pull } from "./protocol.js";

/** The reads kept, by pull request, with the head each one read. */
type Kept = Record<string, { head: string; read: FirstRead }>;

const pullKey = (p: Pull) => `${p.organization}/${p.repositoryId}/${p.id}`;

function readOf(value: unknown): FirstRead | null {
  if (!isObject(value) || typeof value.summary !== "string" || !Array.isArray(value.order)) return null;
  const order = value.order.filter(
    (o): o is { path: string; why: string } => isObject(o) && typeof o.path === "string" && typeof o.why === "string",
  );
  // Reads kept before suggested comments (plan M3 T4) have none.
  const given = value.comments ?? [];
  if (!Array.isArray(given)) return null;
  const comments = given.filter(
    (c): c is SuggestedComment =>
      isObject(c) && typeof c.path === "string" && Number.isInteger(c.line) && typeof c.text === "string",
  );
  // Reads kept before the preview's tags, before chapters, or before the picture, have none.
  const signals = isObject(value.signals) ? signalsOf(value.signals) : null;
  const chapters = value.chapters === undefined || value.chapters === null ? null : chaptersOf(value.chapters);
  const whole = order.length === value.order.length && comments.length === given.length && chapters !== undefined;
  const picture = pictureOf(value.scene, value.props);
  return whole ? { summary: value.summary, order, comments, signals, chapters: chapters ?? null, ...picture } : null;
}

/** A kept read's chapters, or undefined when one of them isn't a chapter. */
function chaptersOf(value: unknown): Chapter[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const chapters = value.filter(
    (c): c is Chapter =>
      isObject(c) &&
      typeof c.title === "string" &&
      typeof c.story === "string" &&
      typeof c.note === "string" &&
      Number.isInteger(c.minutes) &&
      Array.isArray(c.paths) &&
      c.paths.every((p) => typeof p === "string"),
  );
  return chapters.length === value.length ? chapters : undefined;
}

/** The first read's process answer, checked where it enters main. */
export function replyOf(value: unknown): FirstReadReply {
  if (isObject(value) && value.type === "failed" && typeof value.error === "string") {
    return { type: "failed", error: value.error };
  }
  const read = isObject(value) && value.type === "read" ? readOf(value.read) : null;
  if (!read) throw new Error("Claude's first read answered with something that is not a read");
  return { type: "read", read };
}

const isNote = (n: unknown): n is ThreadNote =>
  isObject(n) &&
  typeof n.thread === "number" &&
  (n.answered === "yes" || n.answered === "no" || n.answered === "partly") &&
  typeof n.note === "string" &&
  typeof n.reply === "string";

const isSuggestion = (n: unknown): n is ThreadSuggestion =>
  isObject(n) &&
  typeof n.thread === "number" &&
  (NEXT_STEPS as readonly unknown[]).includes(n.step) &&
  typeof n.why === "string" &&
  typeof n.reply === "string";

function suggestionsOf(value: Record<string, unknown>): ThreadSuggestion[] {
  if (!Array.isArray(value.suggestions) || !value.suggestions.every(isSuggestion))
    throw new Error("Claude's next steps answered with something that is not a list of them");
  return value.suggestions;
}

/** A suggested comment from Claude's answer, or null; anything else isn't one. */
const commentOf = (c: unknown): SuggestedComment | null | undefined =>
  c === null
    ? null
    : isObject(c) && typeof c.path === "string" && Number.isInteger(c.line) && typeof c.text === "string"
      ? { path: c.path, line: c.line as number, text: c.text }
      : undefined;

/**
 * The answer of the process for Claude's other reads of a pull request (plan M3 PC3, PC4), checked where it enters
 * main: a push's read, an answer to a question, next steps on your own pull request (M6 YP5), or why it failed.
 */
export function pullAskReplyOf(value: unknown): PullAskReply {
  if (isObject(value) && value.type === "failed" && typeof value.error === "string") {
    return { type: "failed", error: value.error };
  }
  if (isObject(value) && value.type === "answer" && isObject(value.answer)) {
    const { answer, comment } = value.answer;
    const c = commentOf(comment);
    if (typeof answer !== "string" || c === undefined) throw new Error("Claude's answer is not an answer");
    return { type: "answer", answer: { answer, comment: c } };
  }
  if (isObject(value) && value.type === "suggestions")
    return { type: "suggestions", suggestions: suggestionsOf(value) };
  const read = isObject(value) && value.type === "push" && isObject(value.read) ? value.read : null;
  if (!read || typeof read.summary !== "string" || !Array.isArray(read.threads) || !read.threads.every(isNote))
    throw new Error("Claude's read of a push answered with something that is not a read");
  return { type: "push", read: { summary: read.summary, threads: read.threads } };
}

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

async function readKept(file: string): Promise<Kept> {
  const data = await readJsonFile(file);
  if (data === undefined) return {};
  if (!isObject(data)) throw new Error(`${file} is not an object`);
  const kept: Kept = {};
  for (const [key, value] of Object.entries(data)) {
    const read = isObject(value) ? readOf(value.read) : null;
    if (!read || !isObject(value) || typeof value.head !== "string") throw new Error(`${file}: ${key} is not a read`);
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
  /** Your own pull requests whose review you opened: read like those waiting on you, at each push, until sign-out. */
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
    // Your own pull requests are read only once you open their review (issue 584), and ahead of the rest, as you wait.
    this.#queue = [
      ...pulls.filter((p) => p.group === "yours" && this.#asked.has(pullKey(p)) && due(p)),
      ...pulls.filter((p) => (p.group === "waiting" || p.group === "updated") && due(p)),
    ];
    this.#changed();
    this.#next();
  }

  /**
   * You opened the review of your own pull request `pull`, one Claude may read: it is read next, unless its head is read
   * already, and again at each push while Klådler runs.
   */
  ask(pull: Grouped): void {
    this.#asked.add(pullKey(pull));
    if (pull.head === null || this.#settled(pull) || this.#queue.some((q) => pullKey(q) === pullKey(pull))) return;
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
