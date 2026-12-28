// What Claude has read of a pull request, as its review shows it (plan BR4): what a read that still runs has so far, where it
// is with each chapter, and what it couldn't read.

import type { ChapterAt, FirstRead, InboxPull, Missed, Seen } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { isGenerated } from "../review/generated.js";
import type { ListChapter } from "../review/tree.js";

type SoFar = Pick<FirstRead, "order" | "chapters" | "comments" | "seen" | "missed">;

/** The order, the chapters and the comments Claude has: all of them once it is done, or those of a big read so far. */
export function hasSoFar(firstRead: InboxPull["firstRead"]): SoFar | null {
  if (!firstRead) return null;
  return firstRead.state === "read" ? firstRead.read : (firstRead.so ?? null);
}

/** Where Claude is with a chapter, by its place; null once it is done with all of them. */
export function chapterAt(firstRead: InboxPull["firstRead"], chapter: number): ChapterAt | null {
  if (!firstRead) return null;
  return (firstRead.state === "read" ? firstRead.rest : firstRead.so?.at)?.[chapter] ?? null;
}

/** Why Claude couldn't read a chapter; null when it read it, or is going to. */
export function whyMissed(firstRead: InboxPull["firstRead"], chapter: number): Missed | null {
  const at = chapterAt(firstRead, chapter);
  if (at === "reading" || at === "in line") return null;
  return hasSoFar(firstRead)?.missed?.find((m) => m.chapter === chapter) ?? null;
}

/** Whether Claude can be asked to read what it missed: not while it reads, or is about to. */
export const canReadAgain = (firstRead: InboxPull["firstRead"]) =>
  firstRead?.state === "failed" || (firstRead?.state === "read" && !firstRead.rest);

const some = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

/** What Claude didn't read of a chapter's `files`, and which they are; undefined when it read them all. */
function saidOf(firstRead: InboxPull["firstRead"], chapter: number, files: FileDiff[]): ListChapter["said"] {
  const read = hasSoFar(firstRead);
  const at = chapterAt(firstRead, chapter);
  if (!read || files.length === 0 || at === "reading" || at === "in line") return undefined;
  const names = (of: FileDiff[]) => of.map((f) => f.path);
  const missed = whyMissed(firstRead, chapter);
  if (missed && !missed.alone) {
    const these = files.length === 1 ? "this file" : `these ${files.length} files`;
    return { text: `Claude couldn't read ${these}`, files: names(files) };
  }
  const { seen = {} } = read;
  const unread = files.filter((f) => seen[f.path]?.changes === "none" && seen[f.path]?.file === "none");
  const inPart = files.filter((f) => seen[f.path] && seen[f.path]?.changes !== "all" && !unread.includes(f));
  if (unread.length + inPart.length === 0) return undefined;
  const text =
    unread.length === 0
      ? `Claude read ${some(inPart.length)} only in part`
      : `Claude didn't read ${some(unread.length)}${inPart.length > 0 ? `, ${inPart.length} only in part` : ""}`;
  return { text, files: names([...unread, ...inPart]) };
}

/** Claude's chapters for the list, with what each says about Claude's read of the `files` in it. */
export function listChapters(
  firstRead: InboxPull["firstRead"],
  chapters: readonly ListChapter[] | null,
  files: FileDiff[],
): ListChapter[] | null {
  if (!chapters) return null;
  return chapters.map((chapter, i) => {
    const at = chapterAt(firstRead, i);
    const inside = files.filter((f) => chapter.paths.includes(f.path) && !isGenerated(f));
    return {
      ...chapter,
      at: at === "reading" || at === "in line" ? at : undefined,
      said: saidOf(firstRead, i, inside),
    };
  });
}

/** A row of what the review's foot opens: what Claude did, and of what. `warns` for what it didn't get to read. */
export type ReadRow = { did: string; of: string[]; warns?: true; again?: true };
/** What Claude read of the files to read: how many of them whole or by all their changes, and the rest in rows. */
export type ReadCount = { read: number; files: number; reads: boolean; rows: ReadRow[] };

/** The files named in a row before the rest are counted. */
const MOST_NAMED = 3;
const sentence = (why: string) => `${why.charAt(0).toUpperCase()}${why.slice(1).replace(/\.?$/, ".")}`;
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);

/** The files Claude saw only some of, each with what is missing where that was noted. */
function inPartRow(files: string[], seen: Record<string, Seen>): ReadRow {
  const named = files.slice(0, files.length === MOST_NAMED + 1 ? files.length : MOST_NAMED).map((path) => {
    const left = seen[path]?.left;
    if (!left) return `${nameOf(path)}: Claude saw only some of it.`;
    return `${nameOf(path)}: ${left} of its changed lines didn't fit.`;
  });
  const rest = files.length - named.length;
  return { did: "Read in part", of: rest > 0 ? [...named, `And ${rest} more.`] : named };
}

const DOES = { reading: "Reading", "in line": "In line" } as const;

/**
 * What the foot of a review says and opens; null when Claude read nothing yet, or nobody noted what it saw. It counts the
 * files the read itself had to read, so it stays the same while the review shows only some pushes.
 */
export function readCount(firstRead: InboxPull["firstRead"]): ReadCount | null {
  const read = hasSoFar(firstRead);
  const seen = read?.seen ?? {};
  const files = Object.keys(seen);
  if (!read || files.length === 0) return null;
  const chapters = (read.chapters ?? []).map((chapter, i) => {
    const inside = files.filter((f) => chapter.paths.includes(f));
    return {
      name: `${i + 1} · ${chapter.title}`,
      inside,
      at: chapterAt(firstRead, i),
      missed: whyMissed(firstRead, i),
    };
  });
  const without = chapters.filter((c) => c.at === "reading" || c.at === "in line" || (c.missed && !c.missed.alone));
  const got = files.filter((f) => !without.some((c) => c.inside.includes(f)));
  const didRead = got.filter((f) => seen[f]?.changes === "all");
  const whole = didRead.filter((f) => seen[f]?.file === "whole").length;
  const unread = got.filter((f) => seen[f]?.changes === "none" && seen[f]?.file === "none");
  const inPart = got.filter((f) => !didRead.includes(f) && !unread.includes(f));
  const reads = without.some((c) => c.at === "reading" || c.at === "in line");
  const missedRows = chapters.flatMap(({ name, inside, missed }): ReadRow[] => {
    if (!missed) return [];
    if (missed.alone)
      return [
        { did: "Couldn't finish", of: [`${name}, held against the others. ${sentence(missed.why)}`], warns: true },
      ];
    // Only generated files in it, which nobody counts.
    const counted = inside.length > 0 ? `, ${some(inside.length)}` : "";
    return [{ did: "Couldn't read", of: [`${name}${counted}. ${sentence(missed.why)}`], warns: true }];
  });
  const lacking: ReadRow[] = [
    ...(unread.length > 0 ? [{ did: "Didn't read", of: [some(unread.length)], warns: true as const }] : []),
    ...(inPart.length > 0 ? [inPartRow(inPart, seen)] : []),
  ];
  const count = { read: didRead.length, files: files.length, reads };
  if (reads) {
    const rows = chapters.flatMap(({ name, inside, at, missed }): ReadRow[] => {
      if (missed || inside.length === 0) return [];
      if (at === "reading" || at === "in line") return [{ did: DOES[at], of: [`${name}, ${some(inside.length)}`] }];
      const done = inside.filter((f) => didRead.includes(f)).length;
      return [{ did: "Read", of: [`${name}, ${done < inside.length ? `${done} of ` : ""}${some(inside.length)}`] }];
    });
    return { ...count, rows: [...missedRows, ...rows, ...lacking] };
  }
  const [first, ...others] = missedRows;
  const changes = didRead.length - whole;
  return {
    ...count,
    rows: [
      ...(first ? [{ ...first, again: true as const }, ...others] : []),
      ...lacking,
      ...(changes > 0 ? [{ did: "Only the changes", of: [`${some(changes)}, which Claude didn't open whole`] }] : []),
      ...(whole > 0 ? [{ did: "Whole files", of: [some(whole)] }] : []),
    ],
  };
}
