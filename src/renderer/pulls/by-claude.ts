// What Claude has read of a pull request, as its review shows it (plan BR4): what a read that still runs has so far, where it
// is with each chapter, and what it couldn't read.

import type { ChapterAt, FirstRead, InboxPull } from "@moonvane/azure-devops/protocol";
import type { FileDiff } from "@moonvane/core";
import { isGenerated } from "../review/generated.js";
import type { ListChapter } from "../review/tree.js";

/** The order, the chapters and the comments Claude has: all of them once it is done, or those of a big read so far. */
export function hasSoFar(firstRead: InboxPull["firstRead"]): Pick<FirstRead, "order" | "chapters" | "comments"> | null {
  if (firstRead?.state === "read") return firstRead.read;
  return (firstRead?.state === "reading" && firstRead.so) || null;
}

/** Where Claude is with a chapter, by its place; null once it is done with all of them. */
export function chapterAt(firstRead: InboxPull["firstRead"], chapter: number): ChapterAt | null {
  if (firstRead?.state === "read") return firstRead.rest?.[chapter] ?? null;
  return (firstRead?.state === "reading" && firstRead.so?.at[chapter]) || null;
}

/** Why Claude couldn't read a chapter; null when it read it, or is going to. */
export function whyMissed(firstRead: InboxPull["firstRead"], chapter: number): string | null {
  const at = chapterAt(firstRead, chapter);
  if (firstRead?.state !== "read" || (at !== null && at !== "missed")) return null;
  return firstRead.read.missed?.find((m) => m.chapter === chapter)?.why ?? null;
}

const some = (n: number) => `${n} ${n === 1 ? "file" : "files"}`;

/** What Claude didn't read of a chapter's `files`, and which they are; undefined when it read them all. */
function saidOf(firstRead: InboxPull["firstRead"], chapter: number, files: FileDiff[]): ListChapter["said"] {
  if (firstRead?.state !== "read" || files.length === 0) return undefined;
  const names = (of: FileDiff[]) => of.map((f) => f.path);
  if (whyMissed(firstRead, chapter) !== null) {
    const these = files.length === 1 ? "this file" : `these ${files.length} files`;
    return { text: `Claude couldn't read ${these}`, files: names(files) };
  }
  // The whole chapter is still to come.
  if (firstRead.rest?.[chapter] === "reading" || firstRead.rest?.[chapter] === "in line") return undefined;
  const { seen = {} } = firstRead.read;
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
