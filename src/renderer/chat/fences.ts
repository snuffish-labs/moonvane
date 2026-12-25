/** A line that opens or closes a fenced block: three or more backticks, then an optional language. */
const FENCE = /^ {0,3}(`{3,})\s*([^`\s]*)[^`]*$/;

export type Segment = { kind: "text"; text: string } | { kind: "code"; lang: string | null; code: string };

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
