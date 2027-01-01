/** A line that opens or closes a fenced block: three or more backticks, then an optional language. */
const FENCE = /^ {0,3}(`{3,})\s*([^`\s]*)[^`]*$/;

export type Segment = { kind: "text"; text: string } | { kind: "code"; lang: string | null; code: string };
export type InlineSegment = { kind: "text"; text: string } | { kind: "code"; code: string };

function countTicks(text: string, from: number, limit: number): number {
  let n = 0;
  while (from + n < limit && text[from + n] === "`") n++;
  return n;
}

function findClosingTicks(text: string, from: number, limit: number, ticks: number): number {
  let j = from;
  while (j < limit) {
    if (text[j] !== "`") {
      j++;
      continue;
    }
    const run = countTicks(text, j, limit);
    if (run === ticks) return j;
    j += run;
  }
  return -1;
}

function unwrapCodeSpan(raw: string): string {
  return raw.length >= 2 && raw.startsWith(" ") && raw.endsWith(" ") && /[^ ]/.test(raw) ? raw.slice(1, -1) : raw;
}

/** Splits a plain text segment into text and single-line inline `code` spans (CommonMark backtick rules). */
export function splitInlineCode(text: string): InlineSegment[] {
  if (!text.includes("`")) return [{ kind: "text", text }];
  const out: InlineSegment[] = [];
  let plainStart = 0;
  let i = 0;
  const pushPlain = (end: number) => {
    if (end > plainStart) out.push({ kind: "text", text: text.slice(plainStart, end) });
  };
  while (i < text.length) {
    if (text[i] !== "`") {
      i++;
      continue;
    }
    const ticks = countTicks(text, i, text.length);
    const contentStart = i + ticks;
    const lineEnd = text.indexOf("\n", contentStart);
    const close = findClosingTicks(text, contentStart, lineEnd === -1 ? text.length : lineEnd, ticks);
    if (close > contentStart) {
      pushPlain(i);
      out.push({ kind: "code", code: unwrapCodeSpan(text.slice(contentStart, close)) });
      i = close + ticks;
      plainStart = i;
    } else {
      i = contentStart;
    }
  }
  pushPlain(text.length);
  return out;
}

/** True when `text` contains a completed inline `code` span or a fenced ``` block. */
export function hasCodeSnippet(text: string): boolean {
  if (!text.includes("`")) return false;
  if (splitFences(text).some((s) => s.kind === "code")) return true;
  return splitInlineCode(text).some((s) => s.kind === "code");
}

/** For each line, whether a ``` block is open once it has been read. */
export function openAfterEach(lines: readonly string[]): boolean[] {
  let open: number | null = null;
  return lines.map((line) => {
    const fence = FENCE.exec(line);
    const ticks = fence?.[1]?.length ?? 0;
    if (fence && open === null) open = ticks;
    else if (fence && open !== null && ticks >= open && !fence[2]) open = null;
    return open !== null;
  });
}

/** True when the text ends inside a ``` block that isn't closed yet, so Enter adds a line instead of sending. */
export const insideOpenFence = (textBeforeCaret: string): boolean =>
  openAfterEach(textBeforeCaret.split("\n")).at(-1) === true;

/** The text with a ``` block left open closed, so what comes after it isn't code. */
export function closed(text: string): string {
  if (!insideOpenFence(text)) return text;
  const longest = Math.max(...[...text.matchAll(/`+/g)].map(([ticks]) => ticks.length));
  return `${text}\n${"`".repeat(longest)}`;
}

type Open = { ticks: number; lang: string | null; lines: string[] };

/**
 * The user's message split into plain text and ``` blocks. A block left open runs to the end, as in Markdown. The
 * fence lines themselves are dropped.
 */
export function splitFences(text: string): Segment[] {
  const out: Segment[] = [];
  let plain: string[] = [];
  let code: Open | null = null;
  const flushPlain = () => {
    if (plain.length) out.push({ kind: "text", text: plain.join("\n") });
    plain = [];
  };
  for (const line of text.split("\n")) {
    const fence = FENCE.exec(line);
    const ticks = fence?.[1]?.length ?? 0;
    const lang = fence?.[2] || null;
    if (code && fence && ticks >= code.ticks && !lang) {
      out.push({ kind: "code", lang: code.lang, code: code.lines.join("\n") });
      code = null;
    } else if (code) {
      code.lines.push(line);
    } else if (fence) {
      flushPlain();
      code = { ticks, lang, lines: [] };
    } else {
      plain.push(line);
    }
  }
  if (code) out.push({ kind: "code", lang: code.lang, code: code.lines.join("\n") });
  flushPlain();
  return out;
}
