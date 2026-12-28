// The context rail's "Used in this PR" (plan RX11): where the names a file declares show up on other files' changed
// lines. It reads the diff's own text, so it needs no language server and no checkout.

import type { FileDiff } from "@moonvane/core";
import { languageOf } from "../code/highlight-lang.js";

/**
 * A word after a keyword that declares something, in the languages pull requests here are written in. A variable counts
 * only at the top of a module (unindented, or exported), since a local one is used only where it is declared.
 */
const DECLARES =
  /\b(?:class|interface|enum|struct|record|type|function|def|func|fn)\s+([A-Za-z_$][\w$]*)|^(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g;
/** The languages where `#` starts a comment; in TypeScript and JavaScript it starts a private name instead. */
const HASHES = new Set(["python", "powershell", "bash", "yaml", "toml", "docker"]);
const SCRIPTS = new Set(["typescript", "tsx", "javascript"]);
/** A longer line is generated code, which nobody reads and which would take long to scan. */
const MAX_LINE = 1000;
// A quote, after the prefix that makes the string hold code in braces: C#'s `$"{…}"`, Python's `f"{…}"`.
const QUOTE = /(\$@?|@\$|[fF][rR]?|[rR][fF])?("""|'''|["'`])/y;

type Read = { code: string; at: number };

/**
 * A line's code: its comment gone and its strings empty, but for the code they hold, so `${sum(items)}` in a template
 * uses `sum` and "the sum" doesn't.
 */
function code(text: string, path: string): string {
  const lang = languageOf(path) ?? "";
  const hashes = HASHES.has(lang);
  // Any other language's line that starts with # is a directive or a heading.
  const prose = hashes ? /^\s*#/ : SCRIPTS.has(lang) ? /^\s*(?:\/\*|\*)/ : /^\s*(?:\/\*|\*|#)/;
  if (text.length > MAX_LINE || prose.test(text)) return "";
  const comment = hashes ? "#" : "//";
  // What each quote read as, so quotes that never close aren't read again for every one before them.
  const strings = new Map<number, Read | null>();

  const comments = (at: number) => text.startsWith(comment, at) && !/\S/.test(text.charAt(at - 1));
  const deeper: Record<string, number> = { "{": 1, "}": -1 };
  /** Reads code from `from` to the line's comment or end, or in a string's `field` past the brace that closes it. */
  const readCode = (from: number, field: boolean): Read => {
    let read = "";
    let depth = 0;
    let at = from;
    while (at < text.length) {
      const c = text.charAt(at);
      depth += deeper[c] ?? 0;
      if (field ? depth < 0 : comments(at)) return { code: read, at: at + 1 };
      const next = readString(at) ?? { code: c, at: at + 1 };
      read += next.code;
      at = next.at;
    }
    return { code: read, at };
  };
  /** Reads the string that starts at `at`: null for none, or one this line doesn't close. */
  const readString = (at: number): Read | null => {
    const known = strings.get(at);
    if (known !== undefined) return known;
    QUOTE.lastIndex = at;
    const [opening, prefix, quote] = QUOTE.exec(text) ?? [];
    const inWord = prefix && /[\w$]/.test(text.charAt(at - 1));
    const read =
      opening && quote && !inWord
        ? readTo(quote, at + opening.length, prefix ? "{" : quote === "`" ? "${" : null)
        : null;
    strings.set(at, read);
    return read;
  };
  /** How many characters say one: two for an escape, and for a brace doubled to stand for itself. */
  const sizeOf = (at: number, field: "{" | "${" | null) =>
    /^(?:\\.|\{\{|\}\})/.test(text.slice(at, at + 2)) && (field === "{" || text.charAt(at) === "\\") ? 2 : 1;
  const readTo = (quote: string, from: number, field: "{" | "${" | null): Read | null => {
    let held = '""';
    let at = from;
    while (at < text.length) {
      if (text.startsWith(quote, at)) return { code: held, at: at + quote.length };
      const size = sizeOf(at, field);
      const inside = field && size === 1 && text.startsWith(field, at) ? readCode(at + field.length, true) : null;
      if (inside) held += ` ${inside.code} `;
      at = inside ? inside.at : at + size;
    }
    return null;
  };
  return readCode(0, false).code;
}

// Shorter names (`i`, `id`, `ok`) match everywhere and say nothing; so do the names every class or module has, and
// Python's `__init__`-style ones.
const SHORTEST = 3;
const EVERYWHERE = new Set(["new", "constructor", "init", "main", "run", "get", "set", "Props", "State"]);
const says = (name: string) => name.length >= SHORTEST && !EVERYWHERE.has(name) && !/^__\w+__$/.test(name);

const added = (f: FileDiff) =>
  f.hunks.flatMap((h) => h.lines.filter((l) => l.kind === "add").map((l) => ({ ...l, text: code(l.text, f.path) })));

/** Whether a line uses a name of `word`. Its text is looked at first: reading it as code takes much longer. */
const uses = (word: RegExp, text: string, path: string) => word.test(text) && word.test(code(text, path));

/** The names a file declares on its added lines, each once, in the order they come. */
export function declaredIn(file: FileDiff): string[] {
  const names = added(file).flatMap((l) => [...l.text.matchAll(DECLARES)].map((m) => m[1] ?? m[2] ?? ""));
  return [...new Set(names.filter(says))];
}

/** The names of `names` as a pattern: whole words, the one found its first group. */
const wordOf = (names: readonly string[]) =>
  new RegExp(`(?<![\\p{L}\\p{N}_$])(${names.map((n) => n.replace(/\$/g, "\\$")).join("|")})(?![\\p{L}\\p{N}_$])`, "u");

/** An added line that uses a name, by its new line number, with its text. */
export type Use = { path: string; line: number; text: string };

/** Languages that use each other's names, by their grammar, or by their extension where there is none. */
const TOGETHER = [
  new Set([...SCRIPTS, "vue", "svelte"]),
  new Set(["csharp", "razor", "xaml"]),
  new Set(["java", "kotlin"]),
];
/** The language a file's names belong to: its group's or its own, or its extension where no grammar knows it. */
function namesOf(path: string): unknown {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  // Every file without an extension is alike, since its name doesn't say its language.
  const lang = languageOf(path) ?? (name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "");
  return TOGETHER.find((g) => g.has(lang)) ?? lang;
}

/** Each added line that uses a name read in `path`, in any file of that language, the files in order. */
export function usesOf(name: string, path: string, files: readonly FileDiff[]): Use[] {
  const word = wordOf([name]);
  const language = namesOf(path);
  return files
    .filter((f) => namesOf(f.path) === language)
    .flatMap((f) =>
      f.hunks.flatMap((h) =>
        h.lines.flatMap((l) =>
          l.kind === "add" && l.new && uses(word, l.text, f.path) ? [{ path: f.path, line: l.new, text: l.text }] : [],
        ),
      ),
    );
}

/** A name the file in view declares, with the added lines of other files that use it. */
export type UsedName = { name: string; uses: Use[] };

/** Names a script keeps to itself can't be used elsewhere, so that nothing uses them says nothing. */
function reaches(file: FileDiff, name: string): boolean {
  if (namesOf(file.path) !== TOGETHER[0]) return true;
  // The name an export declares comes before anything but words, or stands in its braces.
  const exported = new RegExp(`^\\s*export\\b[\\w\\s*]*(?:\\{[^}]*)?${wordOf([name]).source}`, "u");
  return added(file).some((l) => exported.test(l.text));
}

/** The names `file` declares, the most used first and those that no other file of its language uses last. */
export function usedIn(file: FileDiff, files: readonly FileDiff[]): UsedName[] {
  const found = new Map<string, Use[]>(declaredIn(file).map((name) => [name, []]));
  if (found.size === 0) return [];
  const word = wordOf([...found.keys()]);
  const every = new RegExp(word, "gu");
  const language = namesOf(file.path);
  for (const f of files) {
    if (f.path === file.path || namesOf(f.path) !== language) continue;
    for (const l of f.hunks.flatMap((h) => h.lines)) {
      if (l.kind !== "add" || l.new === undefined || !uses(word, l.text, f.path)) continue;
      for (const name of new Set(code(l.text, f.path).match(every)))
        found.get(name)?.push({ path: f.path, line: l.new, text: l.text });
    }
  }
  return [...found]
    .map(([name, of]) => ({ name, uses: of }))
    .filter((n) => n.uses.length > 0 || reaches(file, n.name))
    .sort((a, b) => b.uses.length - a.uses.length);
}

/** Whether a file holds tests, by the names test files and their folders have in the languages read here. */
export const isTest = (path: string): boolean =>
  /(?:^|[/._-])(?:tests?|__tests__|specs?|e2e)\/|[._-](?:test|spec|e2e|cy)\.\w+$|(?:^|\/)test_[^/]*$/i.test(path) ||
  /[a-z\d](?:Tests?(?:\.\w+$|\/)|Spec\.(?:kt|scala|groovy|java|swift)$)/.test(path);
