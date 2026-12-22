// The symbols a diff adds or changes (plan RX8), from the same tokens its lines are coloured with, or for a language
// whose grammar marks no declarations, from the lines' text.

import type { FileDiff } from "@moonvane/core";
import { colourLines, languageOf, sidesOf, type Token } from "./highlight.js";

/** A function, class or type declared on an added line: `changed` when a removed line declared the same name, or the line alters it. */
export type DiffSymbol = { kind: string; name: string; state: "new" | "changed"; line: number };

/** A name a line declares; `altered` when the line itself says it was there before, as SQL's ALTER does. */
type Declared = { kind: string; name: string; altered?: boolean };

const TYPE_KIND = /\b(class|interface|enum|struct|record|type|delegate)\b/;

// C# scopes a call's name like a method's (`maybe`). A declaration has a type or a modifier before its name; a call has nothing,
// punctuation, an operator, or one of these words, or its line starts a statement (`if (ready) Send(id);`).
const AFTER_TYPE = /(?:[\w\])]|[\w\])>]\?|[\w\])>?]>)\s+$/;
const STATEMENT = /^[\s})]*(?:else\s+)?(?:if|while|for|foreach|using|lock|switch|catch)\b/;
const AFTER_WORD =
  /\b(?:await|return|yield|throw|new|if|while|for|foreach|switch|using|lock|catch|when|else|do|in|is|as|and|or|not|case)\s+$/;

// The interface in a method that implements one explicitly: `void IDisposable.Dispose()`.
const INTERFACE = /(?:[A-Z]\w*(?:<[^<>]*>)?\.)+$/;

/** Whether C# text before a method's name says it is called there, not declared. */
function isCall(before: string): boolean {
  const type = before.replace(INTERFACE, "");
  return !AFTER_TYPE.test(type) || AFTER_WORD.test(type) || STATEMENT.test(type);
}

// SQL's and PowerShell's grammars give a declaration no scope of its own, so theirs are read from how the line starts.
const SQL_NAME = String.raw`(?:\[[^\]]+\]|"[^"]+"|` + "`[^`]+`" + String.raw`|[\p{L}\p{N}_#@$]+)`;
const SQL_START = new RegExp(
  [
    String.raw`^\s*(create(?:\s+or\s+(?:alter|replace))?|alter)\s+(?:(?:global|local|temp|temporary|unlogged|materialized)\s+)*`,
    String.raw`(table|view|procedure|proc|function|trigger|type)\s+(?:if\s+(?:not\s+)?exists\s+)?(?:only\s+)?`,
    String.raw`(?:${SQL_NAME}\s*\.\s*)*(${SQL_NAME})`,
  ].join(""),
  "iu",
);
const PS_NAMED = /^\s*(function|filter|class|enum)\s+(?:(?:script|global|local|private):)?([\p{L}\p{N}_-]+)/iu;
// A class's method, `[void] Run([int]$id) {`: a cast has `$` after its type and a static call `::`. One with no return
// type, or a constructor, is told from a call by the block it opens, and from a statement by its name.
const PS_METHOD = /^\s*(?:(?:static|hidden)\s+)*\[[\w.[\], ]+\]\s*([\p{L}_][\p{L}\p{N}_]*)\s*\(/iu;
const PS_UNTYPED = /^\s*(?:(?:static|hidden)\s+)*([\p{L}_][\p{L}\p{N}_]*)\s*\(.*\)\s*\{/iu;
const PS_STATEMENT = /^(?:if|elseif|while|until|for|foreach|switch|param|catch|trap)$/i;

function sqlDeclared(text: string): Declared | null {
  const [, verb = "", kind = "", name = ""] = SQL_START.exec(text) ?? [];
  if (!name) return null;
  return {
    kind: kind.toLowerCase().replace(/^proc$/, "procedure"),
    name: name.replace(/^["[`]|["\]`]$/g, ""),
    ...(verb.toLowerCase() === "alter" ? { altered: true } : {}),
  };
}

function powershellDeclared(text: string): Declared | null {
  const [, kind = "", name] = PS_NAMED.exec(text) ?? [];
  if (name) return { kind: kind.toLowerCase().replace("filter", "function"), name };
  const method = PS_METHOD.exec(text)?.[1] ?? PS_UNTYPED.exec(text)?.[1];
  return method && !PS_STATEMENT.test(method) ? { kind: "function", name: method } : null;
}

const BY_TEXT: Record<string, (text: string) => Declared | null> = {
  sql: sqlDeclared,
  powershell: powershellDeclared,
};

/** What the line's text declares; a line inside a block comment or a string can start like a declaration. */
function declaredIn(tokens: readonly Token[], read: (text: string) => Declared | null): Declared[] {
  const role = tokens.find((t) => t.text.trim())?.role;
  const one = role === "comment" || role === "string" ? null : read(tokens.map((t) => t.text).join(""));
  return one ? [one] : [];
}

/** What a line's tokens declare: each marked name with its kind. */
export function declaredOn(tokens: readonly Token[], lang: string): Declared[] {
  const read = BY_TEXT[lang];
  if (read) return declaredIn(tokens, read);
  let before = "";
  const found: Declared[] = [];
  for (const t of tokens) {
    if (t.decl) {
      const type = TYPE_KIND.exec(before)?.[1];
      const called = t.decl === "maybe" && isCall(before);
      // The colour roles tell a type's name (component) from a function's (tag).
      if (t.role === "component") {
        if (type) found.push({ kind: type, name: t.text.trim() });
      } else if (!called) found.push({ kind: "function", name: t.text.trim() });
    }
    before += t.text;
  }
  return found;
}

/**
 * The symbols `file` declares on its added lines, in line order; none for a file with no grammar. `whole` is the file
 * now: without the class around it, a method in a hunk reads as a call. An added file needs none, being all one hunk.
 */
export async function symbolsOf(file: FileDiff, whole: readonly string[] | null): Promise<DiffSymbol[]> {
  const lang = languageOf(file.path);
  if (!lang) return [];
  const sides = sidesOf(file, whole);
  const [old, now] = await Promise.all([
    colourLines(sides.old.join("\n"), lang),
    colourLines(sides.now.join("\n"), lang),
  ]);
  const lines = file.hunks.flatMap((h) => h.lines);
  const gone = new Set(
    lines
      .filter((l) => l.kind === "del")
      .flatMap((l) => declaredOn(old[sides.oldAt.get(l.old ?? 0) ?? -1] ?? [], lang).map((d) => d.name)),
  );
  return lines
    .filter((l) => l.kind === "add")
    .flatMap((l) =>
      declaredOn(now[sides.nowAt.get(l.new ?? 0) ?? -1] ?? [], lang).map(({ altered, ...d }) => ({
        ...d,
        state: altered || gone.has(d.name) ? ("changed" as const) : ("new" as const),
        line: l.new ?? 0,
      })),
    );
}
