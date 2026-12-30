// Claude's first read of a big pull request (decision 2284): one ask splits it into chapters, each chapter is read by an
// ask of its own, and a last one looks across them and writes what is about the whole. Browser-safe: no Node imports.

import type { FileDiff } from "@moonvane/core/diff";
import type { OpenedFile, ReadOnlyRequest } from "@moonvane/core/read-only";
import { CHANGES_CHARS, changesOf, changesSize, mostSeen, type Seen, seenOf, toRead, untold } from "./changes.js";
import {
  ASKED,
  CHANGES_SAY,
  type Chapter,
  chaptersOf,
  commentsAsked,
  commentsOf,
  type FirstRead,
  type FirstReadAsk,
  fileList,
  firstReadOf,
  HOW_TO_WALK,
  keptSeen,
  orderOf,
  READ_MAX_TURNS,
  READ_TIMEOUT_MS,
  type SuggestedComment,
  WHAT_TO_SAY,
} from "./first-read.js";
import { rulesSay } from "./rules.js";

/** More files to read than this make a pull request big. */
const MANY_FILES = 20;
/** Fewer than this stay one read however long their changes are: there is too little to split. */
const FEW_FILES = 5;
/** Chapters read at the same time: each is a Claude Code process of its own. */
const AT_ONCE = 3;
const MAX_CHAPTERS = 8;
const CHAPTER_COMMENTS = 6;
const ACROSS_COMMENTS = 5;

/** Whether a pull request is read chapter by chapter: too many files, or more changes than one ask holds. */
export function isBig(diffs: readonly FileDiff[]): boolean {
  const files = toRead(diffs).length;
  return files > MANY_FILES || (files > FEW_FILES && changesSize(diffs) > CHANGES_CHARS);
}

/** What the read of one chapter found: for the last ask, what it does and what to hold against the other chapters. */
type ChapterRead = { found: string; across: string; comments: SuggestedComment[]; seen: Record<string, Seen> };

/** Where Claude is with a chapter while a big read runs. */
export type ChapterAt = "read" | "reading" | "in line" | "missed";

/** How far a big read has come: how it was split, and each chapter's read, or why it failed. */
export type Parts = {
  order: FirstRead["order"];
  chapters: Chapter[];
  reads: (ChapterRead | { error: string })[];
};

/** Why a chapter has no read before Claude got to it. */
export const NOT_YET = "It wasn't read";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

const about = (ask: FirstReadAsk) =>
  `a teammate's pull request: "${ask.title}" by ${ask.author}, from ${ask.source} into ${ask.target}.\n` +
  "The working folder is the PR's source branch.";

function requestOf(cwd: string, prompt: string[], properties: Record<string, unknown>): ReadOnlyRequest {
  return {
    cwd,
    prompt: prompt.join("\n"),
    schema: { type: "object", properties, required: Object.keys(properties) },
    maxTurns: READ_MAX_TURNS,
    timeoutMs: READ_TIMEOUT_MS,
    kind: "first-read",
    what: "Claude's first read",
  };
}

function splitRequest(cwd: string, ask: FirstReadAsk): ReadOnlyRequest {
  const prompt = [
    `You are preparing the review of ${about(ask)}`,
    "It is too big to read in one go. Split it into chapters that are each read on their own after this, so put what has",
    `to be understood together in one chapter: at most ${MAX_CHAPTERS} chapters, about as long as each other. Put every`,
    "changed file in exactly one, tests with the code they test, and generated, lock and other mechanical files in a",
    "chapter of their own. List every changed file once in the order a reviewer should read them, with why. Open files",
    "only where the changes don't tell you what belongs together.",
    "Changed files:",
    fileList(ask.files),
    "",
    CHANGES_SAY,
    changesOf(ask.diffs).text,
  ];
  return requestOf(cwd, prompt, { order: ASKED.order, chapters: ASKED.chapters });
}

const chapterLine = (c: Chapter, i: number) => `${i + 1}. ${c.title}: ${c.story}`;

const diffsIn = (ask: FirstReadAsk, chapter: Chapter) => ask.diffs.filter((d) => chapter.paths.includes(d.path));

function chapterRequest(cwd: string, ask: FirstReadAsk, chapters: Chapter[], chapter: Chapter): ReadOnlyRequest {
  const prompt = [
    `You are reviewing one chapter of ${about(ask)}`,
    "The chapters, each reviewed on its own:",
    ...chapters.map(chapterLine),
    "",
    `Yours is "${chapter.title}".${chapter.note ? ` To check in it: ${chapter.note}` : ""} Read all its changes, open the`,
    "files where the changes don't show enough, and look up what they call and who calls them. Then suggest comments the",
    `reviewer could leave on specific lines of this chapter's files: ${WHAT_TO_SAY}. Most files need none. Check the`,
    "line numbers in the files; don't guess them. Say too what this chapter does, and what the other chapters must agree",
    "with that you couldn't settle here, such as a rule or a name that must be the same in both.",
    ...rulesSay(
      ask.rules.filter((r) => r.files.some((f) => chapter.paths.includes(f))),
      ask.target,
    ),
    "",
    CHANGES_SAY,
    changesOf(diffsIn(ask, chapter)).text,
  ];
  return requestOf(cwd, prompt, {
    found: { type: "string", description: "What this chapter changes and where it is risky, in at most 120 words." },
    across: {
      type: "string",
      description: "What to hold against the other chapters, naming the code; empty if nothing.",
    },
    comments: commentsAsked(CHAPTER_COMMENTS, "Comments on this chapter's files worth leaving for the author"),
  });
}

function chapterReadOf(output: unknown, ask: FirstReadAsk, chapter: Chapter, opened: OpenedFile[]): ChapterRead {
  const { found, across, comments } = isObject(output) ? output : {};
  if (typeof found !== "string") throw new Error("Claude's read of a chapter came back without what it found");
  const files = ask.files.filter((f) => chapter.paths.includes(f.path));
  return {
    found: found.trim(),
    across: typeof across === "string" ? across.trim() : "",
    comments: commentsOf(comments, { ...ask, files }),
    // Files of other chapters it opened count too.
    seen: seenOf(new Map([...untold(ask.diffs), ...changesOf(diffsIn(ask, chapter)).told]), opened),
  };
}

function wholeRequest(cwd: string, ask: FirstReadAsk, { chapters, reads }: Parts): ReadOnlyRequest {
  const found = chapters.flatMap((c, i) => {
    const read = reads[i];
    const said =
      !read || "error" in read
        ? ["   Its read failed: open its files yourself for what you say about them."]
        : [
            `   Found: ${read.found}`,
            ...(read.across ? [`   Hold against the others: ${read.across}`] : []),
            ...read.comments.map((m) => `   Comment on ${m.path}:${m.line}: ${m.text}`),
          ];
    return [chapterLine(c, i), ...c.paths.map((p) => `   - ${p}`), ...said];
  });
  const prompt = [
    `You are finishing the first read of ${about(ask)}`,
    "It was read one chapter at a time, and this is what each read found. First look for problems between the chapters,",
    "which no single read could see: go through what they say to hold against the others, open the files on both sides,",
    `and suggest comments for what doesn't agree (${WHAT_TO_SAY}). Don't repeat a comment that is there. Then write a`,
    "short summary of what the whole PR does and where a reviewer should look closely, and say about how long a careful",
    "review takes, how many changes are likely bugs, the comments' among them, and whether tests were added.",
    HOW_TO_WALK,
    ...rulesSay(ask.rules, ask.target),
    "",
    ...found,
  ];
  const { summary, minutes, likelyBugs, testsAdded, lead, steps } = ASKED;
  const comments = commentsAsked(ACROSS_COMMENTS, "Comments on problems between chapters");
  return requestOf(cwd, prompt, { summary, comments, minutes, likelyBugs, testsAdded, lead, steps });
}

/** At most MAX_CHAPTERS, since each is an ask of its own: the ones past it are read as one. */
function atMost(chapters: Chapter[]): Chapter[] {
  if (chapters.length <= MAX_CHAPTERS) return chapters;
  const rest = chapters.slice(MAX_CHAPTERS - 1);
  const last: Chapter = {
    title: "The rest",
    story: `${rest.map((c) => c.title).join(", ")}.`,
    note: rest.flatMap((c) => c.note || []).join(" "),
    paths: rest.flatMap((c) => c.paths),
    minutes: rest.reduce((sum, c) => sum + c.minutes, 0),
  };
  return [...chapters.slice(0, MAX_CHAPTERS - 1), last];
}

function splitOf(output: unknown, ask: FirstReadAsk): Parts {
  const o = isObject(output) ? output : {};
  const chapters = chaptersOf(o.chapters, ask);
  if (!chapters || !Array.isArray(o.order)) throw new Error("Claude didn't split the pull request into chapters");
  return { order: orderOf(o.order, ask), chapters: atMost(chapters), reads: [] };
}

export const firstOnLine = (c: SuggestedComment, i: number, all: SuggestedComment[]) =>
  all.findIndex((o) => o.path === c.path && o.line === c.line && o.text === c.text) === i;

/** What a big read needs from outside. */
export type BigRead = {
  cwd: string;
  /** Asks Claude once, and gives `parse` its answer and the changed files it opened, by their paths in the change. */
  run: <T>(request: ReadOnlyRequest, parse: (output: unknown, opened: OpenedFile[]) => T) => Promise<T>;
  /** Rejects when the read may not go on: Settings says no by now, or the branch moved. Called before each ask. */
  still: () => Promise<void>;
  /** An earlier read of the same commit that missed something: what it has isn't asked again. */
  from: Parts | null;
  /**
   * Told how far it has come, and where it is with each chapter, each time a part starts or is done: a later read can go
   * on from there.
   */
  keep: (parts: Parts, at: ChapterAt[]) => void;
};

/**
 * Whether the chapters hold the files the pull request changes now: another target branch gives other files at the same
 * commit, and then the chapters no longer fit.
 */
function holdsAll({ chapters }: Parts, { files }: FirstReadAsk): boolean {
  const held = new Set(chapters.flatMap((c) => c.paths));
  return held.size === files.length && files.every((f) => held.has(f.path));
}

/**
 * Reads a big pull request in parts. A chapter whose read fails is named in `missed` and leaves the others; when every
 * one fails, or the first or the last ask does, the read fails.
 */
export async function readBig(ask: FirstReadAsk, { cwd, run, still, from, keep }: BigRead): Promise<FirstRead> {
  let parts = from && holdsAll(from, ask) ? from : null;
  if (!parts) {
    await still();
    parts = await run(splitRequest(cwd, ask), (output) => splitOf(output, ask));
  }
  const { order, chapters } = parts;
  const reads = chapters.map((_, i) => parts?.reads[i] ?? { error: NOT_YET });
  const left = chapters.flatMap((chapter, i) => ("error" in (reads[i] ?? {}) ? [{ chapter, i }] : []));
  const running = new Set<number>();
  const tell = () => {
    const at = reads.map((read, i): ChapterAt => {
      if (!("error" in read)) return "read";
      if (running.has(i)) return "reading";
      return left.some((c) => c.i === i) ? "in line" : "missed";
    });
    keep({ order, chapters, reads: [...reads] }, at);
  };
  tell();
  // Set once the read may not go on, so no other chapter starts.
  let stopped = false;
  const next = async (): Promise<void> => {
    const todo = stopped ? undefined : left.shift();
    if (!todo) return;
    const { chapter, i } = todo;
    running.add(i);
    try {
      await still();
    } catch (err) {
      stopped = true;
      throw err;
    }
    tell();
    reads[i] = await run(chapterRequest(cwd, ask, chapters, chapter), (output, opened) =>
      chapterReadOf(output, ask, chapter, opened),
    ).catch((err: unknown) => ({ error: err instanceof Error ? err.message : String(err) }));
    running.delete(i);
    tell();
    return next();
  };
  await Promise.all(Array.from({ length: AT_ONCE }, next));
  const done = reads.filter((r) => !("error" in r)) as ChapterRead[];
  const missed = reads.flatMap((r, chapter) => ("error" in r ? [{ chapter, why: r.error }] : []));
  if (done.length === 0) throw new Error(missed[0]?.why ?? "Claude read no chapter");
  await still();
  return run(wholeRequest(cwd, ask, { order, chapters, reads }), (output, opened) => {
    const whole = firstReadOf({ ...(isObject(output) ? output : {}), order, chapters }, ask);
    return {
      ...whole,
      comments: [...done.flatMap((r) => r.comments), ...whole.comments].filter(firstOnLine),
      seen: mostSeen([...done.map((r) => r.seen), seenOf(untold(ask.diffs), opened)]),
      ...(missed.length > 0 && { missed }),
    };
  });
}

/** How far a big read came, as kept on disk; null for none. */
export function partsOf(value: unknown): Parts | null {
  if (value === undefined) return null;
  const { order, chapters, reads } = isObject(value) ? value : {};
  const split = chaptersOf(chapters);
  if (!Array.isArray(order) || !split || !Array.isArray(reads))
    throw new Error("Claude's first read has parts it can't read");
  return {
    order: orderOf(order),
    chapters: split,
    reads: reads.map((r: unknown) => {
      if (isObject(r) && typeof r.error === "string") return { error: r.error };
      if (!isObject(r) || typeof r.found !== "string" || typeof r.across !== "string")
        throw new Error("Claude's first read has a chapter's read it can't read");
      return { found: r.found, across: r.across, comments: commentsOf(r.comments), seen: keptSeen(r.seen) };
    }),
  };
}
