// What a pull request changed, written out for Claude's reads, and what Claude saw of each file. Claude's tools read only
// the branch as it is now, so what was removed reaches it only here. Browser-safe: no Node imports.

import type { DiffLine, FileDiff } from "@moonvane/core/diff";
import { isGenerated } from "@moonvane/core/generated";
import type { OpenedFile } from "@moonvane/core/read-only";

/**
 * What Claude saw of a changed file. `changes`: how much of its changes stood in what Claude was given. `file`: how much
 * of the file as it is now Claude opened itself.
 */
export type Seen = { changes: "all" | "some" | "none"; file: "whole" | "part" | "none" };

/** Most characters of changes in one ask, about 15,000 to 20,000 tokens: room for Claude to open files beside them. */
export const CHANGES_CHARS = 60_000;

const MARK = { context: " ", add: "+", del: "-" } as const;
/** A line as Claude gets it: its number in the file as the pull request has it, which a removed line lacks. */
const lineOf = (l: DiffLine) => `${l.new ?? ""}\t${MARK[l.kind]}${l.text}\n`;

const headOf = (f: FileDiff) =>
  `=== ${f.path} (${f.status}${f.oldPath ? `, was ${f.oldPath}` : ""}, +${f.added} −${f.removed})\n`;

const linesOf = (f: FileDiff): string[] =>
  f.hunks.flatMap((h) => [`@@ ${h.section}`.trimEnd().concat("\n"), ...h.lines.map(lineOf)]);

const sizeOf = (lines: string[]) => lines.reduce((n, l) => n + l.length, 0);

/** The files with changes worth showing: not generated, and text. */
export const toRead = (files: readonly FileDiff[]) => files.filter((f) => !f.binary && !isGenerated(f));

/** How many characters the changes take when nothing is left out. */
export const changesSize = (files: readonly FileDiff[]) => toRead(files).reduce((n, f) => n + sizeOf(linesOf(f)), 0);

/** The lines that fit in `room`, from the first. */
function fitting(lines: string[], room: number): string[] {
  let used = 0;
  const end = lines.findIndex((l) => {
    used += l.length;
    return used > room;
  });
  return end === -1 ? lines : lines.slice(0, end);
}

/**
 * The changes of `files` in at most about `limit` characters, and how much of each file's stand in it. The smallest
 * files go first, so one large file never pushes out the rest; what is left is shared by the larger ones, each cut
 * where its share ends, with a line that says so.
 */
export function changesOf(
  files: readonly FileDiff[],
  limit = CHANGES_CHARS,
): { text: string; told: Map<string, Seen["changes"]> } {
  const told = new Map<string, Seen["changes"]>(files.map((f) => [f.path, "none"]));
  const texts = new Map<string, string>();
  const bySize = toRead(files)
    .map((file) => ({ file, lines: linesOf(file) }))
    .sort((a, b) => sizeOf(a.lines) - sizeOf(b.lines));
  let room = limit;
  bySize.forEach(({ file, lines }, i) => {
    const shown = fitting(lines, room / (bySize.length - i));
    room -= sizeOf(shown);
    const cut = lines.length - shown.length;
    told.set(file.path, cut === 0 ? "all" : shown.length > 0 ? "some" : "none");
    texts.set(file.path, shown.join("") + (cut > 0 ? `(${cut} more lines of changes aren't shown here)\n` : ""));
  });
  const text = files.map((f) => {
    if (f.binary) return `${headOf(f)}(not text)\n`;
    return headOf(f) + (texts.get(f.path) ?? "(generated, so its changes aren't shown here)\n");
  });
  return { text: text.join("\n"), told };
}

/** How much of a file the lines Claude opened cover. */
function coverOf(opened: OpenedFile[]): Seen["file"] {
  if (opened.length === 0) return "none";
  let next = 1;
  for (const { from, to } of [...opened].sort((a, b) => a.from - b.from)) {
    if (from > next) return "part";
    next = Math.max(next, to + 1);
  }
  return next > Math.max(...opened.map((o) => o.total)) ? "whole" : "part";
}

/** What Claude saw of each changed file: the changes it was `told`, and the files it `opened`, by their changed path. */
export const seenOf = (
  told: ReadonlyMap<string, Seen["changes"]>,
  opened: readonly OpenedFile[],
): Record<string, Seen> =>
  Object.fromEntries(
    [...told].map(([path, changes]) => [path, { changes, file: coverOf(opened.filter((o) => o.path === path)) }]),
  );

const CHANGES = { none: 0, some: 1, all: 2 };
const FILE = { none: 0, part: 1, whole: 2 };

/** The most any of several reads saw of each file. */
export function mostSeen(reads: readonly Record<string, Seen>[]): Record<string, Seen> {
  const most: Record<string, Seen> = {};
  for (const [path, seen] of reads.flatMap((r) => Object.entries(r))) {
    const had = most[path] ?? seen;
    most[path] = {
      changes: CHANGES[seen.changes] > CHANGES[had.changes] ? seen.changes : had.changes,
      file: FILE[seen.file] > FILE[had.file] ? seen.file : had.file,
    };
  }
  return most;
}

/** Whether Claude saw a file's changes, all of them or by opening the whole file. */
export const wasRead = (seen: Seen) => seen.changes === "all" || seen.file === "whole";
