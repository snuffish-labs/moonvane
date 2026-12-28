// What a pull request changed, written out for Claude's reads, and what Claude saw of each file. Claude's tools read only
// the branch as it is now, so what was removed reaches it only here. Browser-safe: no Node imports.

import type { DiffLine, FileDiff } from "@moonvane/core/diff";
import { isGenerated } from "@moonvane/core/generated";
import type { OpenedFile } from "@moonvane/core/read-only";

/**
 * What Claude saw of a changed file. `changes`: how much of its changes, in what it was given or by opening the whole
 * file when only added lines were left out. `file`: how much of the file as it is now Claude opened itself. `left`: how
 * many added and removed lines it saw neither way; there when it saw some of the changes, and absent in reads kept from
 * before that was noted.
 */
export type Seen = { changes: "all" | "some" | "none"; file: "whole" | "part" | "none"; left?: number };

/** How much of a file's changes stood in what Claude was given, how many lines didn't, and how many of those were removed. */
export type Told = { changes: Seen["changes"]; left: number; leftRemoved: number };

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

/** The least a file gets while there is room, so thousands of files don't leave each with too little to show. */
const LEAST = 1_000;
const isRemoved = (line: string) => line.startsWith(`\t${MARK.del}`);
const isAdded = (line: string) => /^\d+\t\+/.test(line);

/** Every file to read, with none of its changes given. */
export const untold = (files: readonly FileDiff[]): Map<string, Told> =>
  new Map(toRead(files).map((f) => [f.path, { changes: "none", left: f.added + f.removed, leftRemoved: f.removed }]));

/** One path can have two changes, as when a file becomes a link: together they are given only as far as both are. */
const both = (a: Told | undefined, b: Told): Told =>
  a
    ? {
        changes: a.changes === b.changes ? a.changes : "some",
        left: a.left + b.left,
        leftRemoved: a.leftRemoved + b.leftRemoved,
      }
    : b;

/**
 * The changes of `files` in at most about `limit` characters, and how much of each file's stand in it. The smallest
 * files go first, so one large file never pushes out the rest; what is left is shared by the larger ones, each cut
 * where its share ends, with a line that says so. Generated files and those that aren't text are left out.
 */
export function changesOf(
  files: readonly FileDiff[],
  limit = CHANGES_CHARS,
): { text: string; told: Map<string, Told> } {
  const told = new Map<string, Told>();
  const texts = new Map<FileDiff, string>();
  const bySize = toRead(files)
    .map((file) => ({ file, lines: [headOf(file), ...linesOf(file)] }))
    .sort((a, b) => sizeOf(a.lines) - sizeOf(b.lines));
  let room = limit;
  bySize.forEach(({ file, lines }, i) => {
    const fits = fitting(lines, Math.min(room, Math.max(LEAST, room / (bySize.length - i))));
    // A heading alone shows nothing.
    const shown = fits.length > 1 || lines.length === 1 ? fits : [];
    const left = lines.slice(Math.max(shown.length, 1));
    const changes = left.length === 0 ? "all" : shown.length > 0 ? "some" : "none";
    const leftRemoved = left.filter(isRemoved).length;
    const cut = leftRemoved + left.filter(isAdded).length;
    told.set(file.path, both(told.get(file.path), { changes, left: cut, leftRemoved }));
    if (shown.length === 0) return;
    const text = shown.join("") + (left.length > 0 ? `(${left.length} more lines of changes aren't shown here)\n` : "");
    room = Math.max(0, room - text.length);
    texts.set(file, text);
  });
  const missing = bySize.length - texts.size;
  const text = [
    ...files.flatMap((f) => texts.get(f) ?? []),
    ...(missing > 0 ? [`(The changes of ${missing} more files don't fit here.)\n`] : []),
  ];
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

/** What Claude saw of each file to read: the changes it was `told`, and the files it `opened`, by their changed path. */
export const seenOf = (told: ReadonlyMap<string, Told>, opened: readonly OpenedFile[]): Record<string, Seen> =>
  Object.fromEntries(
    [...told].map(([path, { changes: given, left, leftRemoved }]) => {
      const file = coverOf(opened.filter((o) => o.path === path));
      // What was removed isn't in the file any more, so opening it doesn't make up for that.
      const changes = file === "whole" && leftRemoved === 0 ? "all" : given;
      return [path, { changes, file, ...(changes === "some" && { left: file === "whole" ? leftRemoved : left }) }];
    }),
  );

const CHANGES = { none: 0, some: 1, all: 2 };
const FILE = { none: 0, part: 1, whole: 2 };

/** The most any of several reads saw of each file. */
export function mostSeen(reads: readonly Record<string, Seen>[]): Record<string, Seen> {
  const most: Record<string, Seen> = {};
  for (const [path, seen] of reads.flatMap((r) => Object.entries(r))) {
    const had = most[path] ?? seen;
    const changes = CHANGES[seen.changes] > CHANGES[had.changes] ? seen.changes : had.changes;
    const left = [had, seen].flatMap((s) => (s.changes === changes ? (s.left ?? []) : []));
    most[path] = {
      changes,
      file: FILE[seen.file] > FILE[had.file] ? seen.file : had.file,
      ...(left.length > 0 && { left: Math.min(...left) }),
    };
  }
  return most;
}

/** Whether Claude saw all of a file's changes. */
export const wasRead = (seen: Seen) => seen.changes === "all";
