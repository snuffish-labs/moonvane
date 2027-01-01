// Lines of a full-screen view in a terminal: how wide text is there, how it wraps, and its colours.

/** Mocha, as DESIGN.md has it: the view paints its own ground, so it reads the same on every terminal. */
const COLOURS = {
  ground: { rgb: "24;24;37", of256: 234 },
  bar: { rgb: "49;50;68", of256: 236 },
  chosen: { rgb: "61;54;82", of256: 238 },
  text: { rgb: "205;214;244", of256: 189, of16: 39 },
  soft: { rgb: "166;173;200", of256: 146, of16: 90 },
  waiting: { rgb: "250;179;135", of256: 216, of16: 33 },
  working: { rgb: "137;180;250", of256: 111, of16: 34 },
  done: { rgb: "166;227;161", of256: 151, of16: 32 },
  error: { rgb: "243;139;168", of256: 211, of16: 31 },
  accent: { rgb: "203;166;247", of256: 183, of16: 35 },
} as const;

export type Colour = "text" | "soft" | "waiting" | "working" | "done" | "error" | "accent";
export type Span = { text: string; colour?: Colour; bold?: true; on?: "bar" | "chosen" | "cursor" };
export type Line = readonly Span[];

export const span = (text: string, colour?: Colour): Span => ({ text, ...(colour && { colour }) });
export const soft = (text: string): Span => span(text, "soft");
export const bold = (text: string, colour?: Colour): Span => ({ ...span(text, colour), bold: true });

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const letters = (text: string) => [...graphemes.segment(text)].map(({ segment }) => segment);
// Emoji, and the scripts whose letters take two cells: Chinese, Japanese and Korean, and their punctuation.
const WIDE =
  /\p{Emoji_Presentation}|\uFE0F|[\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE6F\uFF00-\uFF60\uFFE0-\uFFE6]|[\u{20000}-\u{3FFFD}]/u;

// A joiner within an emoji is part of it. The rest show nothing themselves, and can turn around or hide what stands by.
const UNSEEN = /(?<!\p{Extended_Pictographic}|\uFE0F|[\u{1F3FB}-\u{1F3FF}])\u200D|(?!\u200D)[\p{Cf}\p{Zl}\p{Zp}]/gu;
const named = (sign: string) => `\\u{${sign.codePointAt(0)?.toString(16).toUpperCase()}}`;

/** `text` as a terminal may have it. What Claude wrote could else move the cursor, or show a command as another one. */
export const plain = (text: string): string =>
  text
    .replace(/\t/g, "  ")
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this takes out.
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "")
    .replace(UNSEEN, named);

export const widthOf = (text: string): number =>
  letters(text).reduce((sum, letter) => sum + (WIDE.test(letter) ? 2 : 1), 0);

const lineWidth = (line: Line) => line.reduce((sum, { text }) => sum + widthOf(text), 0);

/** `text`, or as much of it as fits in `width` with an ellipsis. */
export function cut(text: string, width: number): string {
  if (widthOf(text) <= width) return text;
  let kept = "";
  for (const letter of letters(text)) {
    if (widthOf(kept + letter) >= width) break;
    kept += letter;
  }
  return width > 0 ? `${kept}…` : "";
}

/** `line` in exactly `width` cells, all of them on `on` when given. */
export function filled(line: Line, width: number, on?: Span["on"]): Line {
  const kept: Span[] = [];
  let left = width;
  for (const one of line) {
    const text = cut(plain(one.text), left);
    left -= widthOf(text);
    kept.push({ ...one, text });
    if (left <= 0) break;
  }
  const all = left > 0 ? [...kept, { text: " ".repeat(left) }] : kept;
  return on ? all.map((one) => (one.on ? one : { ...one, on })) : all;
}

/** `left` at the start and `right` at the end of `width` cells. */
export function apart(left: Line, right: Line, width: number, on?: Span["on"]): Line {
  const room = Math.max(0, width - lineWidth(right));
  return filled([...filled(left, room), ...right], width, on);
}

/** What is typed, before the cursor and after it. */
export type Typed = { before: string; after: string };

/** `typed` with its cursor. Where it is wider than `width`, its start gives way, so you see what you type. */
export function typedLine({ before, after }: Typed, width: number): Span[] {
  const [under = " ", ...rest] = letters(after);
  const shown = letters(before);
  while (shown.length > 0 && widthOf(shown.join("")) > width - 3) shown.shift();
  const text = shown.join("");
  return [span(text === before ? text : `…${text}`), { text: under, on: "cursor" }, span(rest.join(""))];
}

/** A word that is wider than the line is broken where the line ends. */
function broken(word: string, width: number): string[] {
  const parts = [""];
  for (const letter of letters(word)) {
    const last = parts.at(-1) ?? "";
    if (last !== "" && widthOf(last + letter) > width) parts.push(letter);
    else parts[parts.length - 1] = last + letter;
  }
  return parts;
}

/** `text` in lines of at most `width`, broken between words. How far a line is indented says something in code. */
export function wrap(text: string, width: number): string[] {
  return text.split("\n").flatMap((paragraph) => {
    const [, indent = "", rest = ""] = /^( *)(.*)$/.exec(plain(paragraph)) ?? [];
    const lines = [indent.length < width ? indent : ""];
    let starts = true;
    for (const word of rest.split(" ").flatMap((one) => broken(one, width))) {
      const last = lines.at(-1) ?? "";
      const longer = starts ? last + word : `${last} ${word}`;
      if (widthOf(longer) <= width) lines[lines.length - 1] = longer;
      else lines.push(word);
      starts = false;
    }
    return lines;
  });
}

const GROUND = { bar: COLOURS.bar, chosen: COLOURS.chosen };

/** What a terminal with `depth` bits of colour gets for a span. With 16 colours or none, it keeps its own ground. */
function styled({ text, colour = "text", bold, on }: Span, depth: number): string {
  const codes: (string | number)[] = [0, ...(bold ? [1] : [])];
  const fore = COLOURS[colour];
  const back = on && on !== "cursor" ? GROUND[on] : COLOURS.ground;
  if (depth >= 24) codes.push(`38;2;${fore.rgb}`, `48;2;${back.rgb}`);
  else if (depth >= 8) codes.push(`38;5;${fore.of256}`, `48;5;${back.of256}`);
  // Turned around as a bar is, a colour would be the ground, and grey on it can't be read.
  else if (depth >= 4 && !on) codes.push(fore.of16);
  if (on === "cursor" || (on && depth < 8)) codes.push(7);
  return `\x1b[${codes.join(";")}m${text}`;
}

/** The whole screen as the terminal gets it, from its first line and with nothing left of what was there. */
export const painted = (lines: readonly Line[], depth: number): string =>
  `\x1b[H${lines.map((line) => line.map((one) => styled(one, depth)).join("")).join("\x1b[0m\r\n")}\x1b[0m`;
