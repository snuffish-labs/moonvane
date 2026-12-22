// Finds a folder listing in plain text, by its indents or its box-drawing characters. What isn't clearly one is null,
// so prose, YAML, logs and a package or component tree stay the text they are. A listing Claude says is one (`lang=tree`)
// is taken at its word, and can mark what is new, moved and removed.
import { languageOf } from "../review/highlight-lang.js";

/** What a line's first column says happens to its entry. */
export const MARKS = { ">": "moved", "+": "new", "-": "removed" } as const;
export type Mark = (typeof MARKS)[keyof typeof MARKS];

/** `line` is the entry's place in the text, from 1, which a comment on it names. `kind` is null when the listing doesn't say. */
export type TreeEntry = {
  line: number;
  name: string;
  note: string;
  kind: "folder" | "file" | null;
  mark: Mark | null;
  children: TreeEntry[];
};

type Line = Omit<TreeEntry, "kind" | "children"> & { lead: string; branch: boolean };

/** A branch's connector and what stands before it; the rest of the line is the entry. */
const BRANCH = /^([│\s]*)[├└╰]─+\s*/;
/** A mark has a space or a branch after it, so `+page.svelte` is a name. */
const MARKED = /^([>+-])(?=[\s│├└╰])/;
/** One name, then maybe a note: after two spaces or a tab, or after a `#`. */
const ENTRY = /^(\S+)(?:(?:\s{2,}|\t|\s(?=#\s))(.*))?$/;
/** A path without spaces, as in `src/ui/`, `[id].tsx`, `~/code/` or `*.md`. Its colon-free letters leave out YAML and logs. */
const NAME = /^(?:~\/|\/)?[\p{L}\p{N}_@.*+()[\]{}$-]+(?:\/[\p{L}\p{N}_@.*+()[\]{}$-]+)*\/?$/u;
const MORE = /^(?:\.{3}|…)$/;
/** `react@18.2.0`: a package tree looks like a folder's, but isn't one. */
const PACKAGE = /@\d+\.\d/;

const isName = (name: string) => MORE.test(name) || (NAME.test(name) && /[\p{L}\p{N}]|^\.{1,2}\/?$/u.test(name));

function readLine(text: string, line: number, marks: boolean): Line | null {
  const sign = marks ? MARKED.exec(text)?.[1] : undefined;
  const mark = sign ? MARKS[sign as keyof typeof MARKS] : null;
  const full = sign ? text.replace(sign, " ") : text;
  const branch = BRANCH.exec(full);
  const indent = /^\s*/.exec(full)?.[0] ?? "";
  const [, name, said = ""] = ENTRY.exec(full.slice((branch?.[0] ?? indent).length).trimEnd()) ?? [];
  if (!name || !isName(name) || PACKAGE.test(name)) return null;
  // `tree` writes no-break spaces. The one more puts a branch at the edge under the root line above it.
  const lead = branch ? `${branch[1]?.replace(/[^\t]/g, " ")} ` : indent;
  return { line, name, note: said.replace(/^(?:#+|\/\/)\s+/, ""), mark, lead, branch: branch !== null };
}

/** Every line that holds an entry, or null when one holds something else. */
function readLines(text: string, marks: boolean): Line[] | null {
  const lines: Line[] = [];
  for (const [i, full] of text.split("\n").entries()) {
    if (/^[│\s]*$/.test(full)) continue;
    const read = readLine(full, i + 1, marks);
    if (!read) return null;
    lines.push(read);
  }
  return lines;
}

/** Puts each line under the nearest one above it with a shorter indent. Null when it comes back to an indent no line had. */
function nest(lines: readonly Line[], branches: boolean): TreeEntry[] | null {
  const roots: TreeEntry[] = [];
  const open: { lead: string; entry: TreeEntry }[] = [];
  for (const { lead, branch, line, name, note, mark } of lines) {
    let left: string | undefined;
    for (let top = open.at(-1); top && !(lead !== top.lead && lead.startsWith(top.lead)); top = open.at(-1)) {
      left = top.lead;
      open.pop();
    }
    if (left !== undefined && left !== lead) return null;
    const parent = open.at(-1)?.entry;
    // Among branches only a root stands without one.
    if (parent && !branch && branches) return null;
    const entry: TreeEntry = { line, name, note, kind: null, mark, children: [] };
    (parent?.children ?? roots).push(entry);
    open.push({ lead, entry });
  }
  return roots;
}

/** The entries and all in them, in the listing's order. */
export const entriesIn = (entries: readonly TreeEntry[]): TreeEntry[] =>
  entries.flatMap((entry) => [entry, ...entriesIn(entry.children)]);

const isFolder = (entry: TreeEntry) => entry.name.endsWith("/") || entry.children.length > 0;

function kindOf(entry: TreeEntry, slashes: boolean): TreeEntry["kind"] {
  if (isFolder(entry)) return "folder";
  if (MORE.test(entry.name)) return null;
  // Where folders end in a slash, what doesn't is a file. Elsewhere only an extension tells `LICENSE` from `docs`.
  return slashes || /[^.]\.[^.]+$/.test(entry.name) ? "file" : null;
}

/** Whether a listing nobody called one is clearly folders and files, rather than routes, packages or an outline. */
function looksLikeFolders(all: readonly TreeEntry[], branches: boolean): boolean {
  const parents = all.filter((entry) => entry.children.length > 0);
  // Routes, not folders.
  if (parents.some((entry) => entry.children.some((child) => /^[~/]/.test(child.name)))) return false;
  if (branches) {
    // A tree of branches can hold anything, so it has to name a folder or a file, and no file may hold another.
    if (!all.some((entry) => entry.name.endsWith("/") || languageOf(entry.name))) return false;
    return !parents.some((entry) => languageOf(entry.name) || MORE.test(entry.name));
  }
  return parents.length > 0 && parents.every((entry) => entry.name.endsWith("/"));
}

/** `said` is whether Claude calls the text a tree, with `lang=tree`. */
export function readFolderTree(text: string, said = false): TreeEntry[] | null {
  const lines = readLines(text, said);
  if (!lines || lines.length < (said ? 1 : 2)) return null;
  const branches = lines.some((l) => l.branch);
  const roots = nest(lines, branches);
  if (!roots) return null;

  const all = entriesIn(roots);
  if (!said && !looksLikeFolders(all, branches)) return null;
  // The root's slash alone says nothing: `tree src/` puts one there and on no folder in it.
  const marked = all.some((entry) => entry.children.some((child) => child.name.endsWith("/")));
  for (const entry of all) entry.kind = kindOf(entry, marked);
  return roots;
}
