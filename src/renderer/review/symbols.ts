// The symbols a diff adds or changes (plan RX8), from the same tokens its lines are coloured with.

import type { FileDiff } from "@moonvane/core";
import { colourLines, languageOf, sidesOf, type Token } from "./highlight.js";

/** A function, class or type declared on an added line: `changed` when a removed line declared the same name. */
export type DiffSymbol = { kind: string; name: string; state: "new" | "changed"; line: number };

type Declared = { kind: string; name: string };

const TYPE_KIND = /\b(class|interface|enum|struct|record|type|delegate)\b/;

// C# scopes a call's name like a method's. A declaration has a type or a modifier before its name; a call has nothing,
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

/** What a line's tokens declare: each marked name with its kind. */
function declaredOn(tokens: readonly Token[], lang: string): Declared[] {
  let before = "";
  const found: Declared[] = [];
  for (const t of tokens) {
    if (t.decl) {
      const type = TYPE_KIND.exec(before)?.[1];
      const called = lang === "csharp" && isCall(before);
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
      declaredOn(now[sides.nowAt.get(l.new ?? 0) ?? -1] ?? [], lang).map((d) => ({
        ...d,
        state: gone.has(d.name) ? ("changed" as const) : ("new" as const),
        line: l.new ?? 0,
      })),
    );
}
