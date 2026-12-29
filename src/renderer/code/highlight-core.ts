// Shiki tokenizer core (decision 0032): runs inside the highlight Web Worker in the renderer, or directly in Node
// tests/benchmarks. Maps Shiki scopes onto DESIGN.md's `--code-*` roles without HTML injection.

import type { HighlighterCore, LanguageRegistration, ThemeRegistration } from "@shikijs/core";
import type { CodeRole } from "../../ui/components/Diff.js";
import type { Token } from "./highlight-lang.js";

type Grammar = () => Promise<{ default: LanguageRegistration[] }>;

const GRAMMARS: Record<string, Grammar> = {
  typescript: () => import("@shikijs/langs/typescript"),
  tsx: () => import("@shikijs/langs/tsx"),
  javascript: () => import("@shikijs/langs/javascript"),
  json: () => import("@shikijs/langs/json"),
  css: () => import("@shikijs/langs/css"),
  scss: () => import("@shikijs/langs/scss"),
  html: () => import("@shikijs/langs/html"),
  razor: () => import("@shikijs/langs/razor"),
  csharp: () => import("@shikijs/langs/csharp"),
  sql: () => import("@shikijs/langs/sql"),
  powershell: () => import("@shikijs/langs/powershell"),
  bash: () => import("@shikijs/langs/bash"),
  python: () => import("@shikijs/langs/python"),
  yaml: () => import("@shikijs/langs/yaml"),
  xml: () => import("@shikijs/langs/xml"),
  markdown: () => import("@shikijs/langs/markdown"),
  docker: () => import("@shikijs/langs/docker"),
  bicep: () => import("@shikijs/langs/bicep"),
  rust: () => import("@shikijs/langs/rust"),
  go: () => import("@shikijs/langs/go"),
  java: () => import("@shikijs/langs/java"),
  kotlin: () => import("@shikijs/langs/kotlin"),
  swift: () => import("@shikijs/langs/swift"),
  c: () => import("@shikijs/langs/c"),
  toml: () => import("@shikijs/langs/toml"),
};

// The innermost scope a rule names gives a token its colour, and the longest name wins for one scope; the order here
// is DESIGN.md's. A variable has no rule, so it stays plain (decision 0074).
const ROLES: [CodeRole, string[]][] = [
  ["keyword", ["keyword", "storage", "markup.heading", "entity.name.section"]],
  ["keyword", ["keyword.operator.new", "keyword.operator.expression", "keyword.operator.logical.python"]],
  ["function", ["entity.name.function", "support.function", "markup.underline.link"]],
  ["type", ["entity.name.type", "entity.name.class", "entity.name.namespace", "entity.other.inherited-class"]],
  ["type", ["support.type", "support.class"]],
  ["attr", ["entity.other.attribute-name"]],
  ["string", ["string", "punctuation.definition.string", "variable.parameter.url"]],
  ["string", ["markup.inline.raw", "markup.fenced_code"]],
  ["number", ["constant.numeric", "constant.language", "constant.character", "support.constant"]],
  ["operator", ["keyword.operator", "storage.type.function.arrow"]],
  ["property", ["variable.other.property", "variable.other.object.property", "variable.other.constant.property"]],
  ["property", ["variable.other.enummember", "variable.other.member", "variable.other.key"]],
  ["property", ["entity.name.variable.property", "entity.name.variable.enum-member", "support.variable.property"]],
  ["property", ["meta.object-literal.key", "support.type.property-name", "punctuation.support.type.property-name"]],
  ["parameter", ["variable.parameter", "entity.name.variable.parameter"]],
  ["tag", ["entity.name.tag", "comment.block.documentation storage.type", "keyword.other.documentation"]],
  ["punct", ["punctuation", "meta.brace", "keyword.operator.type.annotation"]],
  ["punct", ["keyword.operator.key-value", "keyword.operator.access.dot"]],
  ["comment", ["comment", "punctuation.definition.comment"]],
  ["doc", ["comment.block.documentation", "comment.line.documentation", "comment.line.triple-slash.documentation"]],
  ["doc", ["comment.block.javadoc"]],
];

// The names declarations give. A theme rule can't carry a flag, so these underline, and the underline becomes `decl`.
const DECLARATIONS = [
  "entity.name.type.class",
  "entity.name.type.interface",
  "entity.name.type.struct",
  "entity.name.type.enum",
  "entity.name.type.alias",
  "entity.name.type.delegate",
  "entity.name.type.namespace",
  "entity.name.type.module",
  "meta.definition.method entity.name.function",
  "meta.definition.function entity.name.function",
  "meta.definition.variable entity.name.function",
  "meta.function.python entity.name.function",
];
// C#, in a Razor page too, scopes a call's name like a method's, so a call is told apart later (enclosing.ts, symbols.ts):
// bold as well, which becomes `maybe`.
const MAYBE_DECLARATION = "entity.name.function.cs";
// What a comment or a string holds keeps the style of the whole, whatever its role, such as a doc comment's tag or the
// names in a template string: it becomes `in`. A string in a doc comment is the comment's.
const COMMENT = ["comment", "comment string"];
const STRING = "string";
const ITALIC = 1;
const STRIKETHROUGH = 8;
const BOLD = 2;
const UNDERLINE = 4;

const PLAIN = "var(--fg)";
const THEME: ThemeRegistration = {
  name: "kladler",
  type: "dark",
  fg: PLAIN,
  bg: "transparent",
  settings: [
    ...ROLES.map(([role, scope]) => ({ scope, settings: { foreground: `var(--code-${role})` } })),
    { scope: DECLARATIONS, settings: { fontStyle: "underline" } },
    { scope: MAYBE_DECLARATION, settings: { fontStyle: "bold underline" } },
    { scope: COMMENT, settings: { fontStyle: "italic" } },
    { scope: STRING, settings: { fontStyle: "strikethrough" } },
  ],
};
const ROLE_OF = new Map<string, CodeRole>(ROLES.map(([role]) => [`var(--code-${role})`, role]));
// Shiki's per-line time limit stops a line partway on a busy CPU and leaves its rest plain (decision 0041), so the
// limit is off and only a line this long (minified code) stays plain, the same on every machine.
const MAX_LINE_LENGTH = 20_000;

let highlighter: Promise<HighlighterCore> | null = null;
const loading = new Map<string, Promise<void>>();

async function grammarFor(lang: string): Promise<HighlighterCore> {
  // Shiki and its JS regex engine load only on the first highlight request (inside the worker when in a browser).
  highlighter ??= Promise.all([import("@shikijs/core"), import("@shikijs/engine-javascript")]).then(([core, engine]) =>
    core.createHighlighterCore({
      themes: [THEME],
      langs: [],
      engine: engine.createJavaScriptRegexEngine({ forgiving: true }),
    }),
  );
  const shiki = await highlighter;
  const grammar = GRAMMARS[lang];
  if (!grammar) throw new Error(`No grammar for ${lang}`);
  if (!loading.has(lang))
    loading.set(
      lang,
      grammar().then((m) => shiki.loadLanguage(...m.default)),
    );
  await loading.get(lang);
  return shiki;
}

/** A Shiki token as ours: its role from its colour, `decl` and `in` from the styles their rules give. */
function tokenOf(t: { content: string; color?: string | undefined; fontStyle?: number | undefined }): Token {
  const role = t.color ? ROLE_OF.get(t.color) : undefined;
  const style = t.fontStyle ?? 0;
  const decl = style & UNDERLINE ? (style & BOLD ? ("maybe" as const) : true) : undefined;
  const within = style & ITALIC ? ("comment" as const) : style & STRIKETHROUGH ? ("string" as const) : undefined;
  return {
    text: t.content,
    ...(role ? { role } : {}),
    ...(decl ? { decl } : {}),
    ...(within ? { in: within } : {}),
  };
}

/** The text's lines as tokens with their roles; a token joins the one before it when all but their text match. */
export async function colourLinesDirect(code: string, lang: string): Promise<Token[][]> {
  const shiki = await grammarFor(lang);
  return shiki
    .codeToTokensBase(code, {
      lang,
      theme: THEME.name ?? "",
      tokenizeTimeLimit: 0,
      tokenizeMaxLineLength: MAX_LINE_LENGTH,
    })
    .map((line) => {
      const out: Token[] = [];
      for (const t of line) {
        const next = tokenOf(t);
        const last = out.at(-1);
        if (last && last.role === next.role && last.decl === next.decl && last.in === next.in) last.text += next.text;
        else out.push(next);
      }
      return out;
    });
}
