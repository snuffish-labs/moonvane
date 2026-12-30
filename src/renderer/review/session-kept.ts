// What you did in a session's review, kept under the session's link: its id is another one at the next launch.

import { type DraftComment, isDraftComment } from "../../shared/sent-comments.js";
import { readLists, writeList } from "./kept.js";
import type { Viewed } from "./viewed.js";

const DRAFTS = "kladler.reviewDrafts";

/** The drafts in the review of session `id`, kept under `link`; throws when the saved drafts can't be read. */
export function readDrafts(link: string, id: string): DraftComment[] {
  const { [link]: drafts = [], [id]: numbered } = readLists(DRAFTS, isDraftComment);
  if (!numbered) return drafts;
  // Kept by an older MoonVane, under the id: which session had it then isn't known, so the one that has it now takes them.
  const all = [...numbered, ...drafts];
  writeDrafts(link, all);
  writeDrafts(id, []);
  return all;
}

/** Keeps the drafts under `link`; none forgets them. Throws when the page's storage refuses them. */
export function writeDrafts(link: string, drafts: DraftComment[]): void {
  writeList(DRAFTS, isDraftComment, link, drafts);
}

const VIEWED = "moonvane.reviewViewed";
/** Nothing says a session won't come back, so the marks of the ones reviewed longest ago make room. */
const SESSIONS = 50;

type Marks = { link: string; files: [string, string | null][] };

const isMarks = (v: unknown): v is Marks => {
  if (typeof v !== "object" || v === null) return false;
  const m = v as Record<string, unknown>;
  const isFile = (f: unknown) =>
    Array.isArray(f) && typeof f[0] === "string" && (typeof f[1] === "string" || f[1] === null);
  return typeof m.link === "string" && Array.isArray(m.files) && m.files.every(isFile);
};

/** Each session's marks, the one marked last at the end. */
function readMarks(): Marks[] {
  const text = localStorage.getItem(VIEWED);
  if (text === null) return [];
  const data: unknown = JSON.parse(text);
  if (!Array.isArray(data)) throw new Error("The saved marks aren't a list of sessions");
  return data.filter(isMarks);
}

/** The files marked viewed in the review kept under `link`; throws when the saved marks can't be read. */
export function readViewed(link: string): Viewed {
  return new Map(readMarks().find((m) => m.link === link)?.files);
}

/** Keeps the files marked viewed under `link`; none forgets them. Throws when the page's storage refuses them. */
export function writeViewed(link: string, viewed: Viewed): void {
  const marks = readMarks().filter((m) => m.link !== link);
  if (viewed.size > 0) marks.push({ link, files: [...viewed] });
  localStorage.setItem(VIEWED, JSON.stringify(marks.slice(-SESSIONS)));
}
