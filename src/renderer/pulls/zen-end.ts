// What zen mode's end page says of each change (plan ZM3, board ZM-end): what you did there, or what still waits.

import type { FileDiff, Hunk } from "@moonvane/core";
import { linesOf } from "../review/comments.js";
import { hunkAt, type Stop } from "../review/zen-stops.js";

/** Where a draft or a suggestion is. */
type On = { path: string; line: number; removed: boolean };

export type EndRow = {
  stop: Stop;
  /** The lines the change shows, as the file is now, or as it was where nothing is left of them; null without any. */
  lines: string | null;
  says: string;
  isRead: boolean;
  /** Something there still needs you: a suggestion without an answer, or a change that never showed. */
  waits: boolean;
};

const some = (n: number, one: string) => `${n} ${n === 1 ? one : one.replace(/^\w+/, "$&s")}`;
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

function linesIn(hunk: Hunk | undefined): string | null {
  if (!hunk) return null;
  const [line, count] = hunk.newLines > 0 ? [hunk.newStart, hunk.newLines] : [hunk.oldStart, hunk.oldLines];
  const words = linesOf(count > 1 ? { line, end: line + count - 1 } : { line });
  return `${hunk.newLines > 0 ? "" : "removed "}${count > 1 ? "lines" : "line"} ${words}`;
}

function saysOf(isRead: boolean, comments: number, replies: number, waiting: readonly On[], discarded: number): string {
  const [first] = waiting;
  const parts = [
    !isRead && "not read yet",
    comments > 0 && `${some(comments, "comment")} drafted`,
    replies > 0 && `${replies} ${replies === 1 ? "reply" : "replies"} drafted`,
    first && (waiting.length === 1 ? `suggestion on line ${first.line} waits` : `${waiting.length} suggestions wait`),
  ].filter((part) => typeof part === "string");
  if (parts.length > 0) return upper(parts.join(", "));
  return discarded > 0 ? `${discarded === 1 ? "Suggestion" : `${discarded} suggestions`} discarded` : "Read";
}

/** A row for each change; `isRead` tells the ones that showed, or whose file is viewed. */
export function endRows(
  stops: readonly Stop[],
  files: readonly FileDiff[],
  has: {
    drafts: readonly (On & { thread?: number | undefined })[];
    waiting: readonly On[];
    discarded: readonly On[];
    isRead: (stop: Stop) => boolean;
  },
): EndRow[] {
  return stops.map((stop) => {
    const file = files.find((f) => f.path === stop.path);
    const on = <T extends On>(all: readonly T[]) =>
      all.filter((x) => file && x.path === stop.path && hunkAt(file, x.line, x.removed) === stop.hunk);
    const drafts = on(has.drafts);
    const waiting = on(has.waiting);
    const comments = drafts.filter((d) => d.thread === undefined).length;
    const isRead = has.isRead(stop);
    return {
      stop,
      lines: linesIn(file?.hunks[stop.hunk]),
      says: saysOf(isRead, comments, drafts.length - comments, waiting, on(has.discarded).length),
      isRead,
      waits: waiting.length > 0 || !isRead,
    };
  });
}
