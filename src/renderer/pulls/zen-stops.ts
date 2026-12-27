// The changes zen mode goes through (plan ZM1): one hunk at a time, in the order Files lists its files.

import type { Chapter } from "@moonvane/azure-devops/protocol";
import type { FileDiff, Hunk } from "@moonvane/core";
import { isGenerated } from "../review/generated.js";

/** One change: a hunk of a file, or the file itself where it has none (a rename, a picture). */
export type Stop = {
  path: string;
  hunk: number;
  /** The chapter its file is in, by index; null outside them, or without any. */
  chapter: number | null;
};

export const stopKey = (s: { path: string; hunk: number }) => `${s.path}#${s.hunk}`;

/** Every change to read, which those of generated files aren't (decision 0037). */
export function stopsOf(files: readonly FileDiff[], chapters: readonly Pick<Chapter, "paths">[] | null): Stop[] {
  return files
    .filter((f) => !isGenerated(f))
    .flatMap((f) => {
      const at = chapters?.findIndex((c) => c.paths.includes(f.path)) ?? -1;
      const hunks = f.hunks.length > 0 ? f.hunks.map((_, i) => i) : [0];
      return hunks.map((hunk) => ({ path: f.path, hunk, chapter: at === -1 ? null : at }));
    });
}

/** The stops in runs of one chapter, as the bars over the change group them. */
export function chapterRuns(stops: readonly Stop[]): { chapter: number | null; from: number; count: number }[] {
  const runs: { chapter: number | null; from: number; count: number }[] = [];
  stops.forEach((s, i) => {
    const last = runs.at(-1);
    if (last?.chapter === s.chapter) last.count++;
    else runs.push({ chapter: s.chapter, from: i, count: 1 });
  });
  return runs;
}

/** The first line a hunk adds, or the first it takes away (`removed`) where it adds none; no line without a hunk. */
export function firstLine(hunk: Hunk | undefined): { line: number | null; removed: boolean } {
  const added = hunk?.lines.find((l) => l.kind === "add")?.new;
  if (added !== undefined) return { line: added, removed: false };
  const line = hunk?.lines.find((l) => l.kind === "del")?.old ?? null;
  return { line, removed: line !== null };
}

/**
 * Which hunk of the file shows a line of it, as the file is now or, with `removed`, as it was; the first for no line,
 * and -1 where the diff leaves the line out.
 */
export function hunkAt(file: FileDiff, line: number | null, removed = false): number {
  if (line === null) return 0;
  return file.hunks.findIndex((h) =>
    h.lines.some((l) => (removed ? l.kind === "del" && l.old === line : l.new === line)),
  );
}

/** The minutes of the chapters that have a change from `at` on. */
export function minutesFrom(stops: readonly Stop[], at: number, chapters: readonly Pick<Chapter, "minutes">[]): number {
  const left = new Set(stops.slice(at).map((s) => s.chapter));
  return chapters.reduce((sum, c, i) => sum + (left.has(i) ? c.minutes : 0), 0);
}
