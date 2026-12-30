// A repository's own rules for Claude (`.claude/rules`) at a commit, and which of some files each is about. Claude Code
// loads them by itself only in a session that takes the folder's settings, and only as the folder has them now.

import { parse } from "yaml";
import { git } from "../review/diff.js";
import { frontmatterOf } from "./skill-settings.js";

/** A rule file: its path, its text, and those of the asked files it is about. */
export type RuleFile = { path: string; text: string; files: string[] };

/** More patterns than this from one with braces, or a longer one, isn't worked out: the rule then counts for every file. */
const MOST = 1_000;

/**
 * Whether `pattern` fits all of `items`, where a star in it stands for any number of them. It goes back only to the last
 * star, so no pattern makes it slow.
 */
function fits<T, P>(
  items: readonly T[],
  pattern: readonly P[],
  isStar: (p: P) => boolean,
  same: (item: T, p: P) => boolean,
): boolean {
  let at = 0;
  let next = 0;
  let star = -1;
  let from = 0;
  while (at < items.length) {
    const want = pattern[next];
    if (want !== undefined && isStar(want)) {
      star = next++;
      from = at;
    } else if (want !== undefined && same(items[at] as T, want)) {
      at++;
      next++;
    } else if (star >= 0) {
      next = star + 1;
      at = ++from;
    } else return false;
  }
  return pattern.slice(next).every(isStar);
}

const fitsName = (name: string, pattern: string) =>
  fits(
    [...name],
    [...pattern],
    (p) => p === "*",
    (c, p) => p === "?" || p === c,
  );

/** The patterns that one with braces stands for; null when they are too many. */
function expanded(pattern: string): string[] | null {
  let patterns = [pattern];
  for (;;) {
    const next = patterns.flatMap((p) => {
      const [, before = "", either, after = ""] = /^(.*?)\{([^{}]*,[^{}]*)\}(.*)$/.exec(p) ?? [];
      return either === undefined ? [p] : either.split(",").map((one) => before + one + after);
    });
    if (next.length === patterns.length) return patterns;
    if (next.length > MOST) return null;
    patterns = next;
  }
}

/**
 * Whether a rule's pattern covers a file, both from the folder that holds the rule's `.claude`: read as `.gitignore`'s are,
 * in capitals or not. Null for one that isn't worked out here.
 */
function covers(pattern: string, path: string): boolean | null {
  if (pattern.length > MOST || /[[\\]/.test(pattern)) return null;
  const patterns = expanded(pattern.toLowerCase());
  if (!patterns) return null;
  return patterns.some((p) => {
    // Without a slash it is a name at any depth, and one that names a folder covers what is in it.
    const anywhere = /^[^/]*\/?$/.test(p) ? ["**"] : [];
    const parts = [...anywhere, ...p.split("/").filter(Boolean), "**"];
    return fits(path.toLowerCase().split("/"), parts, (part) => part === "**", fitsName);
  });
}

/** The patterns in a line of them, parted by the commas that aren't in braces. */
function patternsIn(line: string): string[] {
  const patterns = [""];
  let depth = 0;
  for (const c of line) {
    if (c === "{") depth++;
    if (c === "}") depth--;
    if (c === "," && depth <= 0) patterns.push("");
    else patterns.push(`${patterns.pop()}${c}`);
  }
  return patterns.map((p) => p.trim()).filter(Boolean);
}

/** A rule's frontmatter. A pattern is often written without quotes, and a star or a brace first is then no YAML. */
function fieldsOf(text: string): unknown {
  const front = frontmatterOf(text);
  try {
    return parse(front);
  } catch {
    const quoted = front.replace(/^(\s*(?:-|[\w-]+:)[^\S\n]+)([^\s"'[#].*)$/gm, (_, field: string, value: string) =>
      field.concat(JSON.stringify(value.trim())),
    );
    try {
      return parse(quoted);
    } catch {
      // Claude Code too takes a rule whose frontmatter it can't read as one without `paths`.
      return null;
    }
  }
}

/** The patterns in a rule's `paths`; null when it has none, or none that can be read, and so holds for every file. */
function patternsOf(text: string): string[] | null {
  const fields = fieldsOf(text);
  const paths = typeof fields === "object" && fields !== null && "paths" in fields ? fields.paths : null;
  const patterns = [paths].flat().flatMap((p) => (typeof p === "string" ? patternsIn(p) : []));
  return patterns.length > 0 ? patterns : null;
}

/** Whether a rule is about a file: the last of its patterns that covers it says so, and one after a `!` says no. */
function isAbout(patterns: readonly string[], path: string): boolean {
  // One rule too many costs less than one missed, so a pattern that isn't worked out only ever adds the file.
  const last = patterns.findLast((p) => covers(p.replace(/^!/, ""), path) ?? !p.startsWith("!"));
  return last !== undefined && !last.startsWith("!");
}

/**
 * The rules at `commit`, in `cwd`'s repository, that are about any of `files`. A folder's own `.claude/rules` are about
 * what is in that folder. A link is left out: it can lead out of the repository.
 */
export async function rulesFor(cwd: string, commit: string, files: readonly string[]): Promise<RuleFile[]> {
  const listed = (await git(cwd, ["ls-tree", "-r", "-z", "--full-tree", commit])).split("\0");
  const found = listed.flatMap((entry) => {
    const [, mode = "", blob = "", path = "", folder = ""] =
      /^(\d+) blob (\S+)\t((.*\/|)\.claude\/rules\/.+\.md)$/s.exec(entry) ?? [];
    const within = files.filter((f) => f.startsWith(folder));
    return mode.startsWith("100") && within.length > 0 ? [{ blob, path, folder, within }] : [];
  });
  const rules = await Promise.all(
    found.map(async ({ blob, path, folder, within }) => {
      const text = (await git(cwd, ["cat-file", "blob", blob])).replace(/\r\n?/g, "\n");
      const patterns = patternsOf(text);
      const about = patterns ? within.filter((f) => isAbout(patterns, f.slice(folder.length))) : within;
      return { path, text, files: about };
    }),
  );
  return rules.filter((r) => r.files.length > 0);
}
