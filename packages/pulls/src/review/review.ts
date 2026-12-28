// A review as the window sends it, whichever host it goes to, checked where it enters main.

import type { Newer } from "./landing.js";

/**
 * A draft comment on one line, or with `end` on every line from `line` to it: the new side's numbers, or the old
 * side's for removed lines. With `thread`, it is a reply in that teammate's thread instead (T3b), and its path and line
 * only say where the thread is. With `part`, the thread is on those characters only, from one of its first line up to one
 * of its last, counted from 0. Main sets `endOffset` before posting: the position after its last line's last character,
 * from `placedOn`, and `on`, the push the comment is tied to. `head` is that push's commit, as the window knows it;
 * without one it goes on the latest.
 */
export type PostComment = {
  path: string;
  line: number;
  end?: number;
  removed: boolean;
  text: string;
  part?: { from: number; to: number };
  thread?: number;
  head?: string;
  endOffset?: number;
  on?: { iteration: number; trackingId: number };
};

/** A teammate's thread to settle on Post (plan M3 TT2): resolved, or won't fix. */
export type PostSettle = { thread: number; status: "fixed" | "wontFix" };
/**
 * How a Post went, for the window: how many comments and thread states are there, and why it stopped if it
 * did. With `newer`, nothing went out: someone pushed since you read, and a post that says it has seen that push goes.
 * `voted`: it stopped after your verdict, which GitHub takes with the comments on lines, so only the rest is left. With
 * `aside`, nothing went out either: GitHub takes that many of the comments on no line, and a post that says it has seen
 * `head` puts them in the review's own text.
 */
export type PostOutcome = {
  posted: number;
  settled: number;
  error: string | null;
  unsure: boolean;
  voted?: true;
  newer?: Newer;
  aside?: { head: string; quoted: number };
};

/** The push the window shows (`read`), and the newer one it told you of (`seen`), if any, each by its commit. */
export type PostAt = { read?: string; seen?: string };

/** What a review sends beside its vote. */
export type SentParts = PostAt & { comments: PostComment[]; settles: PostSettle[] };

/** The window's review, checked but for its vote, which each host has its own of. Throws on anything else. */
export function reviewOf(value: unknown): SentParts & { vote: unknown } {
  const { comments, settles, vote, read, seen } = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  if (!Array.isArray(comments)) throw new Error("Post needs its comments as a list");
  if (!Array.isArray(settles)) throw new Error("Post needs its thread states as a list");
  return {
    vote,
    comments: comments.map(commentOf),
    settles: settles.map(settleOf),
    ...commitIn("read", read),
    ...commitIn("seen", seen),
  };
}

/** A push's commit under its name, checked; nothing when the window doesn't know it. */
function commitIn<Name extends string>(name: Name, value: unknown): { [N in Name]?: string } {
  if (value === undefined) return {};
  if (typeof value !== "string" || value === "") throw new Error("A push to post on needs its commit");
  return { [name]: value } as { [N in Name]?: string };
}

/** One thread state to post, checked: a thread's id, and resolved or won't fix. */
export function settleOf(s: unknown): PostSettle {
  const { thread, status } = (typeof s === "object" && s !== null ? s : {}) as Record<string, unknown>;
  if (!(Number.isInteger(thread) && (thread as number) > 0 && (status === "fixed" || status === "wontFix")))
    throw new Error("A thread state to post needs its thread and fixed or wontFix");
  return { thread: thread as number, status };
}

/** The characters a comment is on, checked; on one line, at least one of them. */
function partOf(p: unknown, oneLine: boolean): { from: number; to: number } {
  const { from, to } = (typeof p === "object" && p !== null ? p : {}) as Record<string, unknown>;
  const placed = Number.isInteger(from) && (from as number) >= 0 && Number.isInteger(to) && (to as number) > 0;
  if (!placed || (oneLine && (to as number) <= (from as number)))
    throw new Error("A comment on part of its lines needs the characters it is on");
  return { from: from as number, to: to as number };
}

/** One comment to post, checked: a reply needs its thread and text; a new thread needs its file, line and side too. */
export function commentOf(c: unknown): PostComment {
  const { path, line, end, removed, text, part, thread, head } = (
    typeof c === "object" && c !== null ? c : {}
  ) as Record<string, unknown>;
  const said = typeof text === "string" && text.trim() !== "";
  const where = typeof path === "string" && Number.isInteger(line) && typeof removed === "boolean";
  if (thread !== undefined) {
    if (!(said && where && Number.isInteger(thread) && (thread as number) > 0))
      throw new Error("A reply to post needs its thread and text");
    return {
      path: path as string,
      line: line as number,
      removed: removed as boolean,
      text: text as string,
      thread: thread as number,
    };
  }
  const range = end === undefined || (Number.isInteger(end) && (end as number) > (line as number));
  if (!(said && where && range && path !== "" && (line as number) > 0))
    throw new Error("A comment to post needs its file, line, side and text");
  return {
    path: path as string,
    line: line as number,
    ...(end === undefined ? {} : { end: end as number }),
    removed: removed as boolean,
    text: text as string,
    ...(part === undefined ? {} : { part: partOf(part, end === undefined) }),
    ...commitIn("head", head),
  };
}

/** Your reply in a reviewer's thread on your own pull request (plan M6, YP2), and whether it resolves the thread. */
export type PostReply = {
  thread: number;
  text: string;
  resolve: boolean;
  /** It answers a comment on the whole pull request, which on GitHub is no thread: the reply is one more comment. */
  onWhole?: true;
};

/** The window's reply, checked where it enters main: a thread, some text, and whether to resolve. */
export function readReply(value: unknown): PostReply {
  const { thread, text, resolve, onWhole } = (typeof value === "object" && value !== null ? value : {}) as Record<
    string,
    unknown
  >;
  if (!(Number.isInteger(thread) && (thread as number) > 0 && typeof text === "string" && text.trim() !== ""))
    throw new Error("A reply needs its thread and text");
  if (typeof resolve !== "boolean") throw new Error("A reply says whether it resolves its thread");
  return { thread: thread as number, text, resolve, ...(onWhole === true && { onWhole }) };
}

/** What a post sends next, once `posted` comments and `settled` thread states are there: "comment 3 of 4". */
export function stepOf(posted: number, comments: number, settled: number, settles: number): string {
  if (posted < comments) return `comment ${posted + 1} of ${comments}`;
  return settled < settles ? `thread state ${settled + 1} of ${settles}` : "the vote";
}
