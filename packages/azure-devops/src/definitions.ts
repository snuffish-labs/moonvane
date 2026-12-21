// Where a name is declared in a teammate's code (plan RX18, decision 0049): `git grep` over the commit a pull request
// is at, in MoonVane's clone. That code is untrusted, so git reads its own objects and never the worktree: no symlink is
// followed, no path leaves the clone, and nothing of the branch runs. No Electron import, so tests use real git.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { extname, join } from "node:path";
import type { Definitions, FoundFile } from "./protocol.js";
import { type PullCheckout, pullRef, repoDir } from "./pull-clones.js";

/** What to look for: a name, and the file it was read in, whose language its declaration is in. */
export type DefinitionAsk = { name: string; path: string };

const TIMEOUT_MS = 10_000;
/** What git may print for one search or one file; a search past it is cut there, and a larger file is left out. */
const MAX_OUTPUT = 1024 * 1024;
const MAX_FILES = 12;
const MAX_LINES = 30;
/** A longer line is minified or data, not a declaration someone reads. */
const MAX_LINE = 500;
/** A declaration names itself early; a line that repeats the name over and over must not hold main up. */
const MAX_PLACES = 5;

const NAME = /^[\p{L}_$][\p{L}\p{N}_$]{0,199}$/u;

/** Languages that use each other's names; a file of any other extension is looked up among its own. */
const TOGETHER = [
  ["ts", "tsx", "mts", "cts", "js", "jsx", "mjs", "cjs"],
  ["cs", "cshtml", "razor"],
  ["c", "h", "cc", "cpp", "hpp"],
];

/** The name and file the page sent; throws for anything but an identifier. */
export function definitionAskOf(value: unknown): DefinitionAsk {
  const { name, path } = (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
  if (typeof name !== "string" || !NAME.test(name)) throw new Error("Only a name in the code can be looked up");
  if (typeof path !== "string") throw new Error("A name is looked up from the file it is in");
  return { name, path };
}

/** What ends a search: its time running out (`late`), or that or a newer search (`any`). */
type Stop = { late: AbortSignal; any: AbortSignal };

type Ran = { out: string; code: number; cut: boolean };

/** Why a git command failed: its search was stopped, or git's own error. */
function whyNot(stop: Stop, failed: string): string {
  if (stop.late.aborted) return `The search took longer than ${TIMEOUT_MS / 1000} seconds`;
  return stop.any.aborted ? "Another search took this one's place" : failed;
}

/** One read-only git command in the clone; it rejects when it is cancelled, takes too long or can't run. */
function read(repo: string, args: string[], stop: Stop): Promise<Ran> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      ["-C", repo, "-c", "core.hooksPath=/dev/null", ...args],
      {
        encoding: "utf8",
        maxBuffer: MAX_OUTPUT,
        signal: stop.any,
        // An object the clone lacks is an error, never a reason to go to the network.
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_NO_LAZY_FETCH: "1" },
      },
      (err, out, stderr) => {
        if (!err) return resolve({ out, code: 0, cut: false });
        if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") return resolve({ out, code: 0, cut: true });
        // git says "nothing found" with 1 and no message.
        if (err.code === 1 && stderr === "") return resolve({ out, code: 1, cut: false });
        reject(new Error(whyNot(stop, `git ${args[0]} failed in ${repo}: ${stderr.trim() || err.message}`)));
      },
    );
  });
}

const COMMENT = /^\s*(?:\/\/|\/\*|\*|#(?!define\b)|<!--)/;
const KEYWORD =
  /(?:\b(?:class|interface|enum|struct|record|trait|type|namespace|module|function|def|func|fn|fun|const|let|var|mut)\s+|\bfunction\s*\*\s*|\bfunc\s*\([^()]*\)\s*|#define\s+)$/;
// `int Total`, `Task<int> RunAsync`, `string? Name`: a type or a modifier, then the name.
const TYPED = /(?:[\w\])?]|(?<!=)>)\s+(?:[A-Z]\w*\.)*$/;
const NOT_A_TYPE =
  /\b(?:await|return|yield|throw|new|if|while|for|foreach|switch|using|lock|catch|when|else|do|in|of|is|as|and|or|not|case|import|from|extends|implements|typeof|delete|void 0)\s+$/;
// `if (ready) Save()`: the name after a condition is called there.
const AFTER_CONDITION = /^\W*(?:else\s+)?(?:if|while|for|foreach|using|lock)\b.*\)\s+$/;
// A class's or an object's own member has at most modifiers before its name.
const MEMBER = /^\s*(?:(?:public|private|protected|static|async|readonly|override|abstract|get|set|declare)\s+)*[*#]?$/;

/** How much a line looks like it declares `name` at `at`: 0 the most, null when it only uses it. */
function rankAt(text: string, name: string, at: number): number | null {
  const before = text.slice(0, at);
  const after = text.slice(at + name.length);
  if (KEYWORD.test(before)) return 0;
  const typed = TYPED.test(before) && !NOT_A_TYPE.test(before) && !AFTER_CONDITION.test(before);
  if (typed && /^\s*(?:[(<{;=,]|$)/.test(after)) return 1;
  if (MEMBER.test(before) && /^(?:\??\s*:|\s*(?:<[^<>]*>)?\s*\(.*(?:[{(,]|\)\s*:.*)\s*$)/.test(after)) return 2;
  return null;
}

/** The best rank of `name`'s places on a line. */
function rankOf(text: string, name: string): number | null {
  if (text.length > MAX_LINE || COMMENT.test(text)) return null;
  const places: number[] = [];
  for (let at = text.indexOf(name); at !== -1; at = text.indexOf(name, at + name.length)) {
    // Two code units, since a letter outside the first plane takes both.
    const [before, after] = [text.slice(Math.max(0, at - 2), at), text.slice(at + name.length).slice(0, 2)];
    if (!/[\p{L}\p{N}_$]$/u.test(before) && !/^[\p{L}\p{N}_$]/u.test(after)) places.push(at);
  }
  const ranks = places.slice(0, MAX_PLACES).map((at) => rankAt(text, name, at));
  return ranks.reduce((best, rank) => (best === null || (rank !== null && rank < best) ? rank : best), null);
}

type Hit = { path: string; line: number; rank: number };

/** `git grep -z -n`'s hits (`<commit>:<path>`, line and text, NUL between) that look like declarations. */
function hitsOf(out: string, commit: string, name: string): Hit[] {
  return out.split("\n").flatMap((row) => {
    const [at = "", line = "", text] = row.split("\0");
    // The last row of an output that was cut may be half a one.
    if (text === undefined || !at.startsWith(`${commit}:`) || !/^\d+$/.test(line)) return [];
    const rank = rankOf(text, name);
    return rank === null ? [] : [{ path: at.slice(commit.length + 1), line: Number(line), rank }];
  });
}

/** The commit to search: the one the inbox saw, or the branch's tip when Azure DevOps sent none; null when not there. */
async function commitOf(repo: string, p: PullCheckout, stop: Stop): Promise<string | null> {
  if (!existsSync(join(repo, ".git"))) return null;
  const { out, code } = await read(
    repo,
    ["rev-parse", "--verify", "--quiet", "--end-of-options", `${p.head ?? pullRef(p)}^{commit}`],
    stop,
  );
  return code === 0 ? out.trim() : null;
}

/** The pathspecs of the languages a name in `path` can be declared in; none for a file with no extension. */
function specsOf(path: string): string[] {
  const ext = extname(path).slice(1).toLowerCase();
  if (!/^\w+$/.test(ext)) return [];
  return (TOGETHER.find((g) => g.includes(ext)) ?? [ext]).map((e) => `:(icase)*.${e}`);
}

/**
 * The files of a pull request's commit with lines that look like they declare `name`, the likeliest first, with their
 * text; which of the lines does is for the reader, who has the grammars. It never fetches: `no-clone` until Claude's
 * read has brought the commit in. `signal` cancels it.
 */
export async function findDefinitions(
  root: string,
  p: PullCheckout,
  { name, path }: DefinitionAsk,
  signal: AbortSignal,
): Promise<Definitions> {
  const repo = repoDir(root, p);
  // One deadline for the whole search, not one per git command.
  const late = AbortSignal.timeout(TIMEOUT_MS);
  const stop = { late, any: AbortSignal.any([signal, late]) };
  const commit = await commitOf(repo, p, stop);
  if (commit === null) return { state: "no-clone" };
  // The ones that turn something off are for the user's own git config, which would change what the lines look like.
  const off = ["--no-color", "--no-column", "--no-recurse-submodules"];
  const options = ["-z", "-n", "-I", "-w", "--fixed-strings", "--full-name", ...off];
  const found = await read(repo, ["grep", ...options, "-e", name, commit, "--", ...specsOf(path)], stop);
  const hits = hitsOf(found.out, commit, name).sort((a, b) => a.rank - b.rank);
  const kept = hits.slice(0, MAX_LINES);
  const paths = [...new Set(kept.map((h) => h.path))];
  const files = await Promise.all(
    paths.slice(0, MAX_FILES).map(async (at): Promise<FoundFile | null> => {
      const blob = await read(repo, ["cat-file", "blob", `${commit}:${at}`], stop);
      if (blob.cut) return null;
      const lines = blob.out.replace(/\r?\n$/, "").split(/\r?\n/);
      return { path: at, lines, at: kept.filter((h) => h.path === at).map((h) => h.line) };
    }),
  );
  const readable = files.filter((f) => f !== null);
  const more = found.cut || hits.length > kept.length || paths.length > readable.length;
  return { state: "found", files: readable, more };
}
