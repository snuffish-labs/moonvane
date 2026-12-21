// The context rail's "Used in this PR" (plan RX11): where the names a file declares show up on other files' changed
// lines. It reads the diff's own text, so it needs no language server and no checkout.

import type { FileDiff } from "@moonvane/core";

/**
 * A word after a keyword that declares something, in the languages pull requests here are written in. A variable counts
 * only at the top of a module (unindented, or exported), since a local one is used only where it is declared.
 */
const DECLARES =
  /\b(?:class|interface|enum|struct|record|type|function|def|func|fn)\s+([A-Za-z_$][\w$]*)|^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g;
// A comment's or a string's words ("let them retry", "record created") are prose, not code.
const code = (text: string) =>
  /^\s*(?:\/\/|\/\*|\*|#)/.test(text)
    ? ""
    : text.replace(/\s\/\/.*$/, "").replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g, '""');
// Shorter names (`i`, `id`, `ok`) match everywhere and say nothing; so do the names every class or module has, and
// Python's `__init__`-style ones.
const SHORTEST = 3;
const EVERYWHERE = new Set(["new", "constructor", "init", "main", "run", "get", "set", "Props", "State"]);
const says = (name: string) => name.length >= SHORTEST && !EVERYWHERE.has(name) && !/^__\w+__$/.test(name);

const added = (f: FileDiff) =>
  f.hunks.flatMap((h) => h.lines.filter((l) => l.kind === "add").map((l) => ({ ...l, text: code(l.text) })));

/** The names a file declares on its added lines, each once, in the order they come. */
export function declaredIn(file: FileDiff): string[] {
  const names = added(file).flatMap((l) => [...l.text.matchAll(DECLARES)].map((m) => m[1] ?? m[2] ?? ""));
  return [...new Set(names.filter(says))];
}

export type Use = { name: string; path: string; line: number };

/** Each added line of another file that uses a name `file` declares, by its new line number, the files in order. */
export function usedIn(file: FileDiff, files: FileDiff[]): Use[] {
  const names = declaredIn(file);
  if (names.length === 0) return [];
  const escaped = names.map((n) => n.replace(/\$/g, "\\$"));
  const word = new RegExp(`(?<![\\w$])(${escaped.join("|")})(?![\\w$])`);
  return files
    .filter((f) => f.path !== file.path)
    .flatMap((f) =>
      added(f).flatMap((l) => {
        const name = l.text.match(word)?.[1];
        return name === undefined || l.new === undefined ? [] : [{ name, path: f.path, line: l.new }];
      }),
    );
}
