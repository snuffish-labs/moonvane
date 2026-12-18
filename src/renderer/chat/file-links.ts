// Pure, conservative parser for repo-relative `path:line` references in Markdown prose and inline code (issue 543, E3).
// Runs in the renderer without Node built-ins; main still validates containment against the session or repo checkout.

import type { InlineNode, MarkdownExtension } from "@tanstack/markdown";

export type FileRef = {
  /** Exact matched text, such as `src/main.ts:42` or `packages/core/src/plan.ts:10-20`. */
  raw: string;
  /** Repo-relative path with any leading `./` removed. */
  path: string;
  /** 1-based line number (the first line for ranges like `10-20`). */
  line: number;
  start: number;
  end: number;
};

export type TextSegment = { kind: "text"; text: string } | { kind: "ref"; ref: FileRef };

const MAX_LINE = 999_999;

/** Known file extensions allowed for bare filenames without a slash (e.g. `README.md:5`, `package.json:12`). */
const KNOWN_EXTENSIONS = new Set([
  "adoc",
  "astro",
  "bash",
  "c",
  "cc",
  "cfg",
  "cjs",
  "cmake",
  "conf",
  "cpp",
  "cs",
  "css",
  "csv",
  "cts",
  "cxx",
  "env",
  "ex",
  "exs",
  "fish",
  "fs",
  "go",
  "gql",
  "gradle",
  "graphql",
  "h",
  "hcl",
  "hpp",
  "htm",
  "html",
  "ini",
  "java",
  "js",
  "json",
  "jsonc",
  "jsx",
  "kt",
  "kts",
  "less",
  "lock",
  "log",
  "lua",
  "md",
  "mdx",
  "mjs",
  "mk",
  "mts",
  "nix",
  "php",
  "prisma",
  "proto",
  "py",
  "rb",
  "rs",
  "rst",
  "scala",
  "scss",
  "sh",
  "sql",
  "svelte",
  "svg",
  "swift",
  "tex",
  "tf",
  "toml",
  "ts",
  "tsv",
  "tsx",
  "txt",
  "vue",
  "wgsl",
  "xml",
  "yaml",
  "yml",
  "zig",
  "zsh",
]);

/** Common domain TLDs rejected as extensions even in slash paths so host/path:port strings aren't mistaken for files. */
const DOMAIN_TLDS = new Set(["app", "com", "dev", "edu", "gov", "info", "internal", "io", "local", "net", "org"]);

/** Extensionless filenames recognized when part of a directory path (e.g. `docker/Dockerfile:12`). */
const KNOWN_EXTENSIONLESS = new Set([
  "CHANGELOG",
  "Dockerfile",
  "Gemfile",
  "Jenkinsfile",
  "Justfile",
  "LICENSE",
  "Makefile",
  "Procfile",
  "README",
  "Rakefile",
]);

const LINE_NUM = /^[1-9]\d{0,5}$/;
const EXT_SHAPE = /^[a-z][a-z0-9]{0,7}$/;
const STANDALONE = /^((?:\.\/)?(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+):([1-9]\d{0,5})(?:(-|:)([1-9]\d{0,5}))?$/;

// Skip full URLs first so paths inside `https://...` or `antigravity-ide://...` are never split out.
const SCAN_TOKEN =
  /[a-zA-Z][a-zA-Z0-9+.-]*:\/\/\S+|(?<![A-Za-z0-9_@:/\\.-])((?:\.\/)?(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+):([1-9]\d{0,5})(?:(-|:)([1-9]\d{0,5}))?(?![A-Za-z0-9_:/\\-])/g;

function parseLineNumber(str: string): number | null {
  if (!LINE_NUM.test(str)) return null;
  const n = Number.parseInt(str, 10);
  return n >= 1 && n <= MAX_LINE ? n : null;
}

function validTail(line: number, tailKind: string | undefined, tailStr: string | undefined): boolean {
  if (tailKind === undefined) return true;
  const tail = tailStr ? parseLineNumber(tailStr) : null;
  if (tail === null) return false;
  return tailKind !== "-" || tail >= line;
}

function validFileBase(base: string, hasSlash: boolean): boolean {
  const dot = base.lastIndexOf(".");
  const ext = dot > 0 && dot < base.length - 1 ? base.slice(dot + 1).toLowerCase() : "";
  if (!hasSlash) return ext !== "" && KNOWN_EXTENSIONS.has(ext);
  if (KNOWN_EXTENSIONLESS.has(base)) return true;
  return ext !== "" && (KNOWN_EXTENSIONS.has(ext) || (EXT_SHAPE.test(ext) && !DOMAIN_TLDS.has(ext)));
}

function validateFileRef(
  rawPath: string,
  lineStr: string,
  tailKind: string | undefined,
  tailStr: string | undefined,
): { path: string; line: number } | null {
  const line = parseLineNumber(lineStr);
  if (line === null || !validTail(line, tailKind, tailStr)) return null;

  const normalized = rawPath.startsWith("./") ? rawPath.slice(2) : rawPath;
  if (normalized === "" || normalized.startsWith("/") || normalized.endsWith("/")) return null;
  const segments = normalized.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) return null;
  if (!validFileBase(segments.at(-1) ?? "", segments.length > 1)) return null;

  return { path: normalized, line };
}

/** Parses a standalone file reference (such as an inline code span), returning null if it isn't a valid `path:line`. */
export function parseFileRef(text: string): { path: string; line: number } | null {
  const trimmed = text.trim();
  if (trimmed === "" || trimmed !== text) return null;
  const match = STANDALONE.exec(trimmed);
  if (!match) return null;
  const [, rawPath = "", lineStr = "", tailKind, tailStr] = match;
  return validateFileRef(rawPath, lineStr, tailKind, tailStr);
}

/** Finds every valid repo-relative `path:line` reference in prose, ignoring URLs, timestamps and host:port strings. */
export function fileRefsIn(text: string): FileRef[] {
  const refs: FileRef[] = [];
  for (const match of text.matchAll(SCAN_TOKEN)) {
    const rawPath = match[1];
    const lineStr = match[2];
    if (!rawPath || !lineStr) continue;
    const start = match.index;
    const raw = match[0];
    const end = start + raw.length;
    // Don't match a decimal number after the colon (e.g. `foo.ts:12.5`), while allowing a trailing sentence period.
    if (text[end] === "." && /\d/.test(text[end + 1] ?? "")) continue;
    const parsed = validateFileRef(rawPath, lineStr, match[3], match[4]);
    if (parsed) refs.push({ raw, path: parsed.path, line: parsed.line, start, end });
  }
  return refs;
}

/** Splits `text` into plain text and `path:line` reference segments in order. */
export function splitFileRefs(text: string): TextSegment[] {
  const refs = fileRefsIn(text);
  if (refs.length === 0) return [{ kind: "text", text }];
  const out: TextSegment[] = [];
  let at = 0;
  for (const ref of refs) {
    if (ref.start > at) out.push({ kind: "text", text: text.slice(at, ref.start) });
    out.push({ kind: "ref", ref });
    at = ref.end;
  }
  if (at < text.length) out.push({ kind: "text", text: text.slice(at) });
  return out;
}

function fileRefNode(raw: string, path: string, line: number, code: boolean): InlineNode {
  const props = { path, line: String(line), code: code ? "1" : "" };
  return {
    type: "inlineComponent",
    name: "file-ref",
    tagName: "kd-file-ref",
    attributes: props,
    properties: props,
    children: [{ type: "text", value: raw }],
  };
}

function transformTextNode(node: Extract<InlineNode, { type: "text" }>): InlineNode[] {
  const segments = splitFileRefs(node.value);
  if (segments.length === 1 && segments[0]?.kind === "text") return [node];
  return segments.map((seg) =>
    seg.kind === "text"
      ? { type: "text", value: seg.text }
      : fileRefNode(seg.ref.raw, seg.ref.path, seg.ref.line, false),
  );
}

function transformInlineNode(node: InlineNode): InlineNode[] {
  if (node.type === "link") return [node];
  if (node.type === "strong" || node.type === "emphasis" || node.type === "strike") {
    return [{ ...node, children: transformInlineNodes(node.children) }];
  }
  if (node.type === "inlineCode") {
    const parsed = parseFileRef(node.value);
    return parsed ? [fileRefNode(node.value, parsed.path, parsed.line, true)] : [node];
  }
  return node.type === "text" ? transformTextNode(node) : [node];
}

function transformInlineNodes(nodes: InlineNode[]): InlineNode[] {
  return nodes.flatMap(transformInlineNode);
}

/** TanStack Markdown extension that turns `path:line` spans in prose and inline code into `kd-file-ref` inline components. */
export const fileRefsExtension: MarkdownExtension = {
  name: "file-refs",
  transformInline: transformInlineNodes,
};
