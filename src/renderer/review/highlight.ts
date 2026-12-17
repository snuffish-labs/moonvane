// Syntax colours from Shiki (decision 0024): its core, the JavaScript regex engine and one grammar per language, loaded
// the first time a file in it shows. Klådler takes tokens, never HTML, and maps them onto DESIGN.md's `--code-*` roles.

import type { FileDiff, DiffLine as Line } from "@kladler/core";
import type { HighlighterCore, LanguageRegistration, ThemeRegistration } from "@shikijs/core";
import { useEffect, useState } from "react";
import type { CodeRole } from "../../ui/components/Diff.js";

export type Token = { text: string; role?: CodeRole };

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

const EXTENSIONS: Record<string, string> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "tsx",
  json: "json",
  jsonc: "json",
  css: "css",
  scss: "scss",
  html: "html",
  htm: "html",
  cshtml: "razor",
  razor: "razor",
  cs: "csharp",
  sql: "sql",
  ps1: "powershell",
  psm1: "powershell",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  py: "python",
  yml: "yaml",
  yaml: "yaml",
  xml: "xml",
  csproj: "xml",
  props: "xml",
  targets: "xml",
  svg: "xml",
  md: "markdown",
  bicep: "bicep",
  rs: "rust",
  go: "go",
  java: "java",
  kt: "kotlin",
  kts: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "c",
  cc: "c",
  hpp: "c",
  toml: "toml",
};

const NAMES: Record<string, string> = { dockerfile: "docker", containerfile: "docker" };

// Fence languages that are neither a grammar's name nor a file extension.
const FENCES: Record<string, string> = {
  "c#": "csharp",
  shell: "bash",
  console: "bash",
  pwsh: "powershell",
  dockerfile: "docker",
};

/** The grammar a Markdown fence's language names, such as `ts`, `csharp` or `c#`; null for one shown plain. */
export function grammarOfFence(lang: string): string | null {
  const l = lang.toLowerCase();
  return Object.hasOwn(GRAMMARS, l) ? l : (EXTENSIONS[l] ?? FENCES[l] ?? null);
}

/** The grammar a file is coloured with, from its name; null for a file shown plain. */
export function languageOf(path: string): string | null {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  const dot = name.lastIndexOf(".");
  return NAMES[name] ?? (dot > 0 ? (EXTENSIONS[name.slice(dot + 1)] ?? null) : null);
}

// Later rules win over earlier ones for the same token, so the narrow scopes come last.
const ROLES: [CodeRole, string[]][] = [
  ["punct", ["punctuation", "meta.brace", "keyword.operator"]],
  ["keyword", ["keyword", "storage", "keyword.control", "markup.heading", "entity.name.section"]],
  ["keyword", ["keyword.operator.new", "keyword.operator.expression", "keyword.operator.logical.python"]],
  ["component", ["entity.name.type", "entity.name.class", "entity.name.namespace", "support.type", "support.class"]],
  ["tag", ["entity.name.function", "support.function", "entity.name.tag", "markup.underline.link"]],
  ["attr", ["entity.other.attribute-name", "support.type.property-name", "variable.other.property.yaml"]],
  ["number", ["constant.numeric", "constant.language", "constant.character", "support.constant"]],
  ["string", ["string", "markup.inline.raw", "markup.fenced_code"]],
  ["comment", ["comment", "punctuation.definition.comment"]],
];

const PLAIN = "var(--fg)";
const THEME: ThemeRegistration = {
  name: "kladler",
  type: "dark",
  fg: PLAIN,
  bg: "transparent",
  settings: ROLES.map(([role, scope]) => ({ scope, settings: { foreground: `var(--code-${role})` } })),
};
const ROLE_OF = new Map<string, CodeRole>(ROLES.map(([role]) => [`var(--code-${role})`, role]));

let highlighter: Promise<HighlighterCore> | null = null;
const loading = new Map<string, Promise<void>>();

async function grammarFor(lang: string): Promise<HighlighterCore> {
  // Shiki itself loads with the first file it colours, as the grammars do, not with the window.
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

/** The text's lines as tokens with their roles; a token joins the one before it when their roles match. */
export async function colourLines(code: string, lang: string): Promise<Token[][]> {
  const shiki = await grammarFor(lang);
  return shiki.codeToTokensBase(code, { lang, theme: THEME.name ?? "" }).map((line) => {
    const out: Token[] = [];
    for (const t of line) {
      const role = t.color ? ROLE_OF.get(t.color) : undefined;
      const last = out.at(-1);
      if (last && last.role === role) last.text += t.content;
      else out.push(role ? { text: t.content, role } : { text: t.content });
    }
    return out;
  });
}

/** The file as it was, from the file now and the diff's hunks applied backwards. */
export function oldFileOf(now: readonly string[], file: FileDiff): string[] {
  const old: string[] = [];
  let next = 1;
  const copyUpTo = (end: number) => {
    old.push(...now.slice(next - 1, Math.max(next - 1, end - 1)));
    next = Math.max(next, end);
  };
  for (const h of file.hunks) {
    copyUpTo(h.newLines === 0 ? h.newStart + 1 : h.newStart);
    old.push(...h.lines.filter((l) => l.kind !== "add").map((l) => l.text));
    next += h.lines.filter((l) => l.kind !== "del").length;
  }
  copyUpTo(now.length + 1);
  return old;
}

/** Both sides' text, and where each numbered line sits in it. Without the whole file, the hunks stand in for it. */
function sidesOf(file: FileDiff, whole: readonly string[] | null) {
  if (whole) {
    const at = (lines: readonly string[]) => new Map(lines.map((_, i) => [i + 1, i]));
    const old = oldFileOf(whole, file);
    return { old, now: [...whole], oldAt: at(old), nowAt: at(whole) };
  }
  const sides = {
    old: [] as string[],
    now: [] as string[],
    oldAt: new Map<number, number>(),
    nowAt: new Map<number, number>(),
  };
  for (const l of file.hunks.flatMap((h) => h.lines)) {
    if (l.old !== undefined) sides.oldAt.set(l.old, sides.old.push(l.text) - 1);
    if (l.new !== undefined) sides.nowAt.set(l.new, sides.now.push(l.text) - 1);
  }
  return sides;
}

type Coloured = { old: Token[][]; now: Token[][]; oldAt: Map<number, number>; nowAt: Map<number, number> };

/**
 * A diff's lines as tokens, coloured from the whole file once `whole` is read, from its hunks until then. A line is
 * plain while its grammar loads, and for a file with no grammar; `error` says why colouring failed.
 */
export function useColours(file: FileDiff | null, whole: readonly string[] | null) {
  const lang = file && !file.binary ? languageOf(file.path) : null;
  const [coloured, setColoured] = useState<Coloured | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!lang || !file) return;
    let live = true;
    const sides = sidesOf(file, whole);
    Promise.all([colourLines(sides.old.join("\n"), lang), colourLines(sides.now.join("\n"), lang)]).then(
      ([old, now]) => live && setColoured({ old, now, oldAt: sides.oldAt, nowAt: sides.nowAt }),
      (err: unknown) =>
        live && setError(`Couldn't colour ${file.path}: ${err instanceof Error ? err.message : String(err)}`),
    );
    return () => {
      live = false;
    };
  }, [file, whole, lang]);
  const tokensOf = (l: Line): readonly Token[] => {
    const row =
      coloured &&
      (l.kind === "del"
        ? coloured.old[coloured.oldAt.get(l.old ?? 0) ?? -1]
        : coloured.now[coloured.nowAt.get(l.new ?? 0) ?? -1]);
    // A line whose text differs from its row (a hunk that no longer matches the file read) stays plain.
    return row && row.map((t) => t.text).join("") === l.text ? row : [{ text: l.text }];
  };
  return { tokensOf, error };
}

const plainLines = (text: string): Token[][] => text.split("\n").map((l) => (l ? [{ text: l }] : []));

/** A block of code's lines as tokens: plain until its grammar loads, and for no grammar; `error` says why it failed. */
export function useColouredText(text: string, grammar: string | null) {
  const [coloured, setColoured] = useState<{ text: string; lines: Token[][] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!grammar) return;
    let live = true;
    colourLines(text, grammar).then(
      (lines) => live && setColoured({ text, lines }),
      (err: unknown) =>
        live && setError(`Couldn't colour this code: ${err instanceof Error ? err.message : String(err)}`),
    );
    return () => {
      live = false;
    };
  }, [text, grammar]);
  return { lines: coloured?.text === text ? coloured.lines : plainLines(text), error };
}
