// Where a review's comments go on GitHub (plan GH5). One review is on one commit: the one you read, also when someone
// pushed since, so each comment stays on the code it is about. After a force push GitHub no longer takes that commit, and
// the review goes on the latest, with each comment on the line it moved to.

import { diffTrees, type FileDiff, git } from "@moonvane/core/diff";
import { isShown, type Lines, landingOf, type Newer, type PostComment, quoteOf, type SentParts } from "@moonvane/pulls";
import { isIn, type Listed } from "./pushes.js";

/** A comment on the lines it is about, as they are on the review's commit. */
export type Placed = PostComment & Lines;

/** Where the review goes, and what was pushed since you read; `quoted` have no line there that
 * GitHub takes comments on, so its own text has them. */
export type Placement = { commit: string; placed: Placed[]; quoted: PostComment[]; newer: Newer | null };

/** The pull request's changes at a commit, from `from`, where its branch left the target. */
type Changes = { from: string; files: FileDiff[] };

async function changesAt(repo: string, base: string, commit: string): Promise<Changes> {
  const from = (await git(repo, ["merge-base", base, commit])).trim();
  return { from, files: await diffTrees(repo, from, commit) };
}

/** What a removed line's file is called where the branch left the target; a comment has its new name. */
const oldPathOf = ({ files }: Changes, path: string) => files.find((f) => f.path === path)?.oldPath ?? path;

/** Where a removed line is once the branch is at `now`: a rebase, or a merge of the target, can move it there. */
async function removedLines(repo: string, was: Changes, now: Changes, c: PostComment): Promise<Lines | null> {
  const old = { ...c, path: oldPathOf(was, c.path) };
  const at = was.from === now.from ? old : landingOf(await diffTrees(repo, was.from, now.from), old);
  if (!at) return null;
  const file = now.files.find((f) => f.status !== "added" && (f.oldPath ?? f.path) === at.path);
  return { ...at, path: file?.path ?? at.path };
}

/** A quoted block of code, whose fence no backticks in it end. */
function inQuote(code: string): string {
  const fence = "`".repeat(Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length)) + 1);
  return [fence, ...code.split("\n"), fence].map((l) => `> ${l}`).join("\n");
}

/** GitHub marks whole lines only, so a comment on a part of them quotes it first (issue 2203). */
async function saying(repo: string, commit: string, changes: Changes, c: PostComment): Promise<PostComment> {
  if (!c.part) return c;
  const file = c.removed ? `${changes.from}:${oldPathOf(changes, c.path)}` : `${commit}:${c.path}`;
  const lines = (await git(repo, ["show", file])).split("\n").slice(c.line - 1, c.end ?? c.line);
  // The end first: on one line, cutting its start moves it.
  lines.push((lines.pop() ?? "").slice(0, c.part.to));
  lines.unshift((lines.shift() ?? "").slice(c.part.from));
  const quote = quoteOf(lines.join("\n"));
  return quote === null ? c : { ...c, text: `${inQuote(quote)}\n\n${c.text.trim()}` };
}

async function newerOf(now: Listed, since: number, landings: Newer["landings"], quoted: boolean[]): Promise<Newer> {
  const { repo, heads, base } = now;
  const [seen, last] = [heads[since - 1]?.commit ?? base, heads.at(-1)?.commit ?? base];
  const subjects = await git(repo, ["log", "--format=%s", last, `^${seen}`, `^${base}`, "--"]);
  const by = heads.at(-1)?.by?.name ?? (await git(repo, ["log", "-1", "--format=%an", last])).trim();
  const range = { from: since, to: heads.length };
  return {
    head: last,
    by,
    commits: subjects.split("\n").filter(Boolean),
    range,
    landings,
    quoted,
  };
}

/** Where `comments`, which aren't replies, go while the pull request is at `now`; `read` is the push the window shows. */
export async function placeOnGitHub(
  now: Listed,
  { comments, read }: Pick<SentParts, "comments" | "read">,
): Promise<Placement> {
  const { repo, heads } = now;
  const last = heads.at(-1);
  if (!last) throw new Error("GitHub lists no push of this pull request");
  const pushAt = (head: string | undefined) => {
    const at = head === undefined ? heads.length : heads.findLastIndex((h) => h.commit === head) + 1;
    if (at === 0) throw new Error("GitHub doesn't list the push you reviewed yet. Try again in a moment");
    return at;
  };
  const shown = heads[pushAt(read) - 1] ?? last;
  // GitHub no longer takes a commit that a force push took away.
  const commit = (await isIn(repo, shown.commit, last.commit)) ? shown.commit : last.commit;
  const known = new Map<string, Promise<Changes>>();
  const changes = (at: string) => {
    const found = known.get(at) ?? changesAt(repo, now.base, at);
    known.set(at, found);
    return found;
  };
  const linesAt = async (from: string, to: string, c: PostComment): Promise<Lines | null> => {
    if (from === to) return c;
    if (c.removed) return removedLines(repo, await changes(from), await changes(to), c);
    return landingOf(await diffTrees(repo, from, to), c);
  };
  const placed: Placed[] = [];
  const quoted: PostComment[] = [];
  const isQuoted: boolean[] = [];
  const landings: Newer["landings"] = [];
  let since = pushAt(read);
  for (const c of comments) {
    since = Math.min(since, pushAt(c.head));
    const from = c.head ?? last.commit;
    const lands = await linesAt(from, last.commit, c);
    landings.push(lands && { path: lands.path, line: lands.line, ...(lands.end !== undefined && { end: lands.end }) });
    const at = await linesAt(from, commit, c);
    const said = await saying(repo, from, await changes(from), c);
    // GitHub refuses the whole review for one comment on a line outside the changes it shows.
    const takes = at !== null && isShown((await changes(commit)).files, at, c.removed);
    isQuoted.push(!takes);
    if (takes) placed.push({ ...said, path: at.path, line: at.line, ...(at.end !== undefined && { end: at.end }) });
    else quoted.push(said);
  }
  const newer = since === heads.length ? null : await newerOf(now, since, landings, isQuoted);
  return { commit, placed, quoted, newer };
}
