// Pure file-extension and fence-language mapping for syntax highlighting (no Shiki imports so the main renderer
// never pulls grammars or the highlighter into its bundle).

import type { CodeRole } from "../../ui/components/Diff.js";

/** A run of text with its colour role; `decl` marks the name a declaration gives (a class's, a method's), or `maybe`
 * one the C# grammar scopes alike in a call; `in` says it is inside a comment or a string, whatever its role. */
export type Token = { text: string; role?: CodeRole; decl?: true | "maybe"; in?: "comment" | "string" };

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

const GRAMMAR_NAMES = new Set(Object.values(EXTENSIONS).concat(["docker"]));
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
  return GRAMMAR_NAMES.has(l) ? l : (EXTENSIONS[l] ?? FENCES[l] ?? null);
}

/** The grammar a file is coloured with, from its name; null for a file shown plain. */
export function languageOf(path: string): string | null {
  const name = path.slice(path.lastIndexOf("/") + 1).toLowerCase();
  const dot = name.lastIndexOf(".");
  return NAMES[name] ?? (dot > 0 ? (EXTENSIONS[name.slice(dot + 1)] ?? null) : null);
}
