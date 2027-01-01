// Syntax highlighting for template KDL source (direction D, "Split band + calm strings"): marks leading
// `# template:` / `# when:` / `# $data:` lines as a frontmatter band and maps MoonVane DSL tokens onto DESIGN.md's
// `--code-*` roles while keeping quoted prose plain inside green quotes.

import type { CodeRole } from "../../../ui/components/Diff.js";

/** One coloured range on a line, 0-indexed by character offset. */
export type HighlightSpan =
  { from: number; to: number; role: CodeRole } | { from: number; to: number; meta: "quiet" | "faint" };

/** Highlighting for one line of a template's source. */
export type HighlightLine = {
  /** Leading frontmatter lines (`# template:`, `# when:`, `# $data:`), with `"end"` on the last one. */
  frontmatter?: "band" | "end";
  spans: HighlightSpan[];
};

const KEYWORDS = new Set(["surface", "define", "each", "when", "state", "tokens", "patch", "reply"]);
const HEADER_RE = /^(\s*)(#)(\s*)(template:|when:|\$data:)(\s*)(.*)$/;
const JSON_RE = /(\s+)|("(?:\\.|[^"\\])*")(\s*:)?|(-?\d+(?:\.\d+)?)|\b(true|false|null)\b|([{}[\]:,])/g;
const BODY_RE =
  /(\s+)|("""|"(?:\\.|[^"\\])*"?)|(\$[A-Za-z_][\w.-]*|@[A-Za-z_][\w.:[\]-]*)|(\/\/.*|#.*)|(\/[A-Za-z0-9_~./-]+)|(->|[{}[\]()=,;])|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|(--[A-Za-z_][\w-]*)|([A-Za-z_][\w.-]*)/g;

/** Quietly colours `# $data:` JSON so keys, values and punctuation separate without competing with the surface below. */
function highlightQuietJson(src: string, offset: number, spans: HighlightSpan[]): void {
  for (const m of src.matchAll(JSON_RE)) {
    const start = offset + (m.index ?? 0);
    const [, ws, str, colon, num, lit, punct] = m;
    if (ws) continue;
    if (str && colon) {
      spans.push({ from: start, to: start + str.length, meta: "quiet" });
      spans.push({ from: start + str.length, to: start + str.length + colon.length, role: "punct" });
    } else if (str) {
      spans.push({ from: start, to: start + str.length, meta: "faint" });
    } else if (num || lit) {
      const text = num ?? lit ?? "";
      spans.push({ from: start, to: start + text.length, meta: "quiet" });
    } else if (punct) {
      spans.push({ from: start, to: start + punct.length, role: "punct" });
    }
  }
}

/** Finds the last leading `# template:` / `# when:` / `# $data:` line before the surface starts, or -1 if none. */
function lastHeaderLine(lines: readonly string[]): number {
  let last = -1;
  for (let i = 0; i < lines.length; i += 1) {
    const trimmed = (lines[i] ?? "").trim();
    if (trimmed === "") continue;
    if (!trimmed.startsWith("#") && !trimmed.startsWith("//")) break;
    if (HEADER_RE.test(lines[i] ?? "")) last = i;
  }
  return last;
}

/** Highlights one line inside the leading frontmatter band. */
function highlightHeaderLine(line: string, isEnd: boolean): HighlightLine {
  const frontmatter = isEnd ? ("end" as const) : ("band" as const);
  const spans: HighlightSpan[] = [];
  const hdr = HEADER_RE.exec(line);
  if (!hdr) {
    if (line.trim() !== "") spans.push({ from: line.search(/\S/), to: line.length, role: "comment" });
    return { frontmatter, spans };
  }
  const [, lead = "", hash = "", gap = "", label = "", space = "", rest = ""] = hdr;
  const hashFrom = lead.length;
  const labelFrom = hashFrom + hash.length + gap.length;
  const restFrom = labelFrom + label.length + space.length;
  const isData = label === "$data:";
  spans.push({ from: hashFrom, to: labelFrom, role: "punct" });
  spans.push({ from: labelFrom, to: labelFrom + label.length, role: isData ? "parameter" : "tag" });
  if (rest.length > 0) {
    if (isData) highlightQuietJson(rest, restFrom, spans);
    else spans.push({ from: restFrom, to: restFrom + rest.length, meta: "quiet" });
  }
  return { frontmatter, spans };
}

/** Scans non-whitespace KDL tokens from `startPos`, skipping the interior of inline triple-quoted strings. */
function scanBodyMatches(line: string, startPos: number): { matches: RegExpExecArray[]; inTriple: boolean } {
  BODY_RE.lastIndex = startPos;
  const matches: RegExpExecArray[] = [];
  let inTriple = false;
  for (let m = BODY_RE.exec(line); m !== null; m = BODY_RE.exec(line)) {
    if (!m[1]) matches.push(m);
    if (m[2] === '"""') {
      const close = line.indexOf('"""', m.index + 3);
      if (close === -1) {
        inTriple = true;
        break;
      }
      // Jump past the closing triple quote so text inside it stays plain and tokens after it still highlight.
      BODY_RE.lastIndex = close + 3;
    }
  }
  return { matches, inTriple };
}

/** Colours the opening and closing quotes of a string token while leaving its prose plain. */
function pushStringQuotes(line: string, start: number, str: string, spans: HighlightSpan[]): void {
  if (str === '"""') {
    spans.push({ from: start, to: start + 3, role: "string" });
    const close = line.indexOf('"""', start + 3);
    if (close !== -1) spans.push({ from: close, to: close + 3, role: "string" });
    return;
  }
  spans.push({ from: start, to: start + 1, role: "string" });
  if (str.length >= 2 && str.endsWith('"')) {
    spans.push({ from: start + str.length - 1, to: start + str.length, role: "string" });
  }
}

/** Picks the code role for an identifier by its position (node, prop key, action verb or bare enum value). */
function identRole(ident: string, nextPunct: string | undefined, atNodeStart: boolean): CodeRole {
  if (atNodeStart) return KEYWORDS.has(ident) ? "keyword" : "tag";
  if (nextPunct === "=") return "attr";
  if (nextPunct === "(") return "function";
  return "number";
}

/** Records one matched body token and returns whether the next token starts a node. */
function pushBodyMatch(
  line: string,
  m: RegExpExecArray,
  nextPunct: string | undefined,
  atNodeStart: boolean,
  spans: HighlightSpan[],
): boolean {
  const start = m.index;
  const [, , str, ref, comment, pointer, punct, num, cssToken, ident] = m;
  if (comment) {
    spans.push({ from: start, to: start + comment.length, role: "comment" });
    return atNodeStart;
  }
  if (str) {
    pushStringQuotes(line, start, str, spans);
    return false;
  }
  if (punct) {
    spans.push({ from: start, to: start + punct.length, role: punct === "->" ? "operator" : "punct" });
    if (punct === "{" || punct === ";") return true;
    return punct === "}" ? atNodeStart : false;
  }
  if (ident) {
    spans.push({ from: start, to: start + ident.length, role: identRole(ident, nextPunct, atNodeStart) });
    return false;
  }
  const simple: [string | undefined, CodeRole][] = [
    [ref, "parameter"],
    [pointer, "property"],
    [num, "number"],
    [cssToken, "attr"],
  ];
  for (const [text, role] of simple) {
    if (text) spans.push({ from: start, to: start + text.length, role });
  }
  return false;
}

/** Highlights one line of a surface body, carrying triple-quoted string state across lines. */
function highlightBodyLine(line: string, wasInTriple: boolean): { spans: HighlightSpan[]; inTriple: boolean } {
  const spans: HighlightSpan[] = [];
  let pos = 0;
  if (wasInTriple) {
    const close = line.indexOf('"""');
    if (close === -1) return { spans, inTriple: true };
    spans.push({ from: close, to: close + 3, role: "string" });
    pos = close + 3;
  }
  const { matches, inTriple } = scanBodyMatches(line, pos);
  let atNodeStart = pos === 0;
  for (let i = 0; i < matches.length; i += 1) {
    const m = matches[i];
    if (m) atNodeStart = pushBodyMatch(line, m, matches[i + 1]?.[6], atNodeStart, spans);
  }
  return { spans, inTriple };
}

/** Highlights every line of a template's KDL source for `SourceField`. */
export function highlightKdl(lines: readonly string[]): HighlightLine[] {
  const lastHeader = lastHeaderLine(lines);
  const out: HighlightLine[] = [];
  let inTriple = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (i <= lastHeader) {
      out.push(highlightHeaderLine(line, i === lastHeader));
      continue;
    }
    const body = highlightBodyLine(line, inTriple);
    inTriple = body.inTriple;
    out.push({ spans: body.spans });
  }
  return out;
}
