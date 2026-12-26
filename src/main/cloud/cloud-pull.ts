// A cloud session's pull request, read through the GitHub CLI with the sign-in it has (decisions 0014 and 1546):
// MoonVane keeps no token of its own. No Electron import; tests fake the child process.

import { execFile } from "node:child_process";
import { isObject } from "@moonvane/core/json-file";
import { GH_PATHS } from "../feedback/feedback-issue.js";
import type { CloudSession } from "./cloud-sessions.js";

/** The lines the brief asks Claude to start its comments with, so reading them is no guess. */
export const ASKS_LINE = "MoonVane: asks you";
export const DONE_LINE = "MoonVane: done";

/** What Claude's newest comment tells MoonVane, and the rest of the comment. */
export type Said = { what: "asks" | "done"; text: string; at: number };

export type Pull = {
  number: number;
  url: string;
  draft: boolean;
  /** Null while the newest comment of the pull request's author is an ordinary one, or there is none. */
  said: Said | null;
};

/** Why the pull request couldn't be read: whether the CLI is there and signed in, and its own words. */
export type Unread = { kind: "missing" | "signed-out" | "failed"; why: string };

/** The pull request of a branch, null before there is one; or why the CLI couldn't say. */
export type PullRead = { pull: Pull | null } | { unread: Unread };

type Run = (file: string, args: string[]) => Promise<string>;

const run: Run = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 30_000 }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stderr }));
      else resolve(stdout);
    });
  });

/** What a comment tells MoonVane; null for an ordinary comment. */
export function saidIn(body: string): Pick<Said, "what" | "text"> | null {
  // GitHub keeps a comment typed in its form with Windows line ends.
  const [first = "", ...rest] = body.trim().split(/\r?\n/);
  // Claude may set the line in bold or as a heading, end it with a colon, or go on in the same line.
  const line = /^[\s#*_>]*moonvane: (asks you|done)\b[\s*_.:]*(.*)$/i.exec(first);
  if (!line) return null;
  const what = line[1]?.toLowerCase() === "done" ? "done" : "asks";
  return { what, text: [line[2] ?? "", ...rest].join("\n").trim() };
}

/** What may stand under the brief's line: nothing, a trailer, and what Claude Code signs its commits with. */
const SIGNATURE = /^\s*$|^[\w-]+: |^🤖 |^https:/u;

/**
 * What a commit's message tells MoonVane, for a session whose brief asks for it there (plan CA2): the message ends with
 * the line, signed or not. Null for an ordinary commit, and for one that has the line further up, as a squash of
 * earlier commits may.
 */
export function saidInCommit(message: string): Pick<Said, "what" | "text"> | null {
  const lines = message.split(/\r?\n/);
  const at = lines.findLastIndex((line) => /^\s*moonvane: (asks you|done)[\s.]*$/i.test(line));
  if (at < 0 || !lines.slice(at + 1).every((line) => SIGNATURE.test(line))) return null;
  const what = /done/i.test(lines[at] ?? "") ? "done" : "asks";
  return { what, text: lines.slice(0, at).join("\n").trim() };
}

const loginOf = (v: unknown) => (isObject(v) && typeof v.login === "string" ? v.login : null);

/** How far this computer's clock, which says when a session was opened, may be ahead of GitHub's. */
const CLOCKS_APART_MS = 10 * 60_000;

function pullOf(v: unknown, openedAt: number): Pull | null {
  const { number, url, isDraft, author, createdAt: made, comments } = isObject(v) ? v : {};
  const by = loginOf(author);
  if (typeof number !== "number" || typeof url !== "string" || typeof isDraft !== "boolean" || by === null)
    throw new Error("gh didn't say the pull request's number, address, author and whether it is a draft");
  if (typeof made !== "string") throw new Error("gh didn't say when the pull request was opened");
  // A branch that is gone leaves its pull request to the next one of its name.
  if (Date.parse(made) < openedAt - CLOCKS_APART_MS) return null;
  if (!Array.isArray(comments)) throw new Error("gh didn't list the pull request's comments");
  // Only its author's: on a public repository anyone can comment, and Claude writes as whoever opened it.
  const own = comments.filter((c) => isObject(c) && loginOf(c.author) === by).at(-1);
  const { body, createdAt } = isObject(own) ? own : {};
  const said = typeof body === "string" && typeof createdAt === "string" ? saidIn(body) : null;
  return { number, url, draft: isDraft, said: said && { ...said, at: Date.parse(String(createdAt)) } };
}

/** What `gh` answered. The branch was read all the same, so an answer that can't be read is the pull request's trouble. */
function answerOf(out: string, openedAt: number): PullRead {
  try {
    return { pull: pullOf(JSON.parse(out), openedAt) };
  } catch (err) {
    return { unread: { kind: "failed", why: err instanceof Error ? err.message : String(err) } };
  }
}

/**
 * Reads the pull request of a session's branch; one from before the session is another's. An answer of `gh` that can't
 * be read is a read that failed.
 */
export async function readPull(
  session: Pick<CloudSession, "repository" | "branch" | "openedAt">,
  runGh: Run = run,
): Promise<PullRead> {
  const fields = "number,url,isDraft,author,createdAt,comments";
  for (const gh of GH_PATHS) {
    let out: string;
    try {
      out = await runGh(gh, ["pr", "view", session.branch, "--repo", session.repository, "--json", fields]);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") continue;
      const why = String((err as { stderr?: unknown }).stderr ?? "").trim() || String(err);
      if (/no pull requests found/i.test(why)) return { pull: null };
      return { unread: { kind: /gh auth login/i.test(why) ? "signed-out" : "failed", why } };
    }
    return answerOf(out, session.openedAt);
  }
  return { unread: { kind: "missing", why: "gh: command not found" } };
}
