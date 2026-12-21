// The context rail's "Used in this PR" (plan RX11): where the names a file declares show up on other files' changed
// lines. It reads the diff's own text, so it needs no language server and no checkout.

import type { FileDiff } from "@kladler/core";

/** A word after a keyword that declares something, in the languages pull requests here are written in. */
const DECLARES =
  /\b(?:class|interface|enum|struct|record|type|function|def|func|fn|const|let|var|val)\s+([A-Za-z_$][\w$]*)/g;
// Shorter names (`i`, `id`, `ok`) match everywhere and say nothing.
const SHORTEST = 3;

const added = (f: FileDiff) => f.hunks.flatMap((h) => h.lines.filter((l) => l.kind === "add"));

/** The names a file declares on its added lines, each once, in the order they come. */
export function declaredIn(file: FileDiff): string[] {
  const names = added(file).flatMap((l) => [...l.text.matchAll(DECLARES)].map((m) => m[1] ?? ""));
  return [...new Set(names.filter((n) => n.length >= SHORTEST))];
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
