// The lines a text in HTML is edited as (plan DO13): each stands for one of its lines, with Markdown's marks for the few
// looks it can have. A single line break is a new line, which Markdown itself doesn't say.

import { safeHref } from "../parts/safe-href.js";

export type Run = { text: string; bold: boolean; italic: boolean; code: boolean; href: string | null };
/** `mark`: what stands before the line. A numbered line is "1." whatever its number. */
export type Line = { mark: "" | "-" | "1." | "#" | "##" | "###"; runs: Run[] };

export const PLAIN: Omit<Run, "text"> = { bold: false, italic: false, code: false, href: null };

const isEmpty = ({ mark, runs }: Line) => mark === "" && runs.every((r) => r.text.trim() === "");

/** Without the spaces HTML doesn't show at the ends of a line, and without empty lines at the text's ends. */
export function trimmed(lines: Line[]): Line[] {
  for (const line of lines) {
    const last = line.runs.at(-1);
    if (last) last.text = last.text.trimEnd();
    line.runs = line.runs.filter((r) => r.text !== "");
  }
  const first = lines.findIndex((l) => !isEmpty(l));
  return first === -1 ? [] : lines.slice(first, lines.findLastIndex((l) => !isEmpty(l)) + 1);
}

type Say = (text: string) => string;

/** An address between parentheses can have pairs of them, as Wikipedia's do. */
export const IN_LINK = "(?:[^()\\s]|\\([^()\\s]*\\))+";
const ADDRESS = new RegExp(`^${IN_LINK}$`);
const inAddress = (sign: string) => `%${sign.charCodeAt(0).toString(16).padStart(2, "0")}`;

function typedRun({ text, bold, italic, code, href }: Run, say: Say): string {
  if (code) return `\`${text}\``;
  if (href) return `[${say(text)}](${ADDRESS.test(href) ? href : href.replace(/[()\s]/g, inAddress)})`;
  const marks = `${bold ? "**" : ""}${italic ? "*" : ""}`;
  return `${marks}${say(text)}${marks}`;
}

const escaped = (text: string) => text.replace(/[\\`*[\]]/g, "\\$&");
const POINT = /^(?:([-*])|(\d+[.)])|(#{1,3})) /;

/** A line's words, with a backslash before what would be read as a mark only where there is such a thing. */
function typedLine({ mark, runs }: Line, number: number): string {
  const before = mark === "1." ? `${number}. ` : mark && `${mark} `;
  const as = (say: Say) => {
    const said = runs.map((run) => typedRun(run, say)).join("");
    return before + (mark === "" ? said.replace(POINT, (point) => point.replace(/.(?= $)/, "\\$&")) : said);
  };
  const plain = as((text) => text);
  return shapeOfLines([lineTyped(plain)]) === shapeOfLines([{ mark, runs }]) ? plain : as(escaped);
}

export function typedLines(lines: readonly Line[]): string {
  let number = 0;
  return lines
    .map((line) => {
      number = line.mark === "1." ? number + 1 : 0;
      return typedLine(line, number);
    })
    .join("\n");
}

const RUNS =
  /\\([\\`*[\]#.)-])|`([^`]+)`|\[((?:\\.|[^\]\\])+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|\*\*\*((?:\\.|[^*\\])+)\*\*\*|\*\*((?:\\.|[^*\\])+)\*\*|\*((?:\\.|[^*\s\\])(?:(?:\\.|[^*\\])*(?:\\.|[^*\s\\]))?)\*/g;
const unescaped = (text: string) => text.replace(/\\([\\`*[\]#.)-])/g, "$1");

/** The run a mark in the typed text stands for; null for a link to what isn't an address. */
function markedRun([, sign, code, name, href, both, bold, italic]: RegExpExecArray): Run | null {
  if (sign !== undefined) return { ...PLAIN, text: sign };
  if (code !== undefined) return { ...PLAIN, text: code, code: true };
  if (name !== undefined) {
    const address = safeHref(href ?? null);
    return address === null ? null : { ...PLAIN, text: unescaped(name), href: address };
  }
  const text = unescaped(both ?? bold ?? italic ?? "");
  return { ...PLAIN, text, bold: italic === undefined, italic: bold === undefined };
}

const isUnmarked = ({ bold, italic, code, href }: Run) => !bold && !italic && !code && href === null;

function runsOf(text: string): Run[] {
  const runs: Run[] = [];
  const add = (run: Run) => {
    const last = runs.at(-1);
    if (last && isUnmarked(last) && isUnmarked(run)) last.text += run.text;
    else if (run.text !== "") runs.push(run);
  };
  let from = 0;
  for (const found of text.matchAll(RUNS)) {
    const run = markedRun(found);
    if (!run) continue;
    add({ ...PLAIN, text: text.slice(from, found.index) });
    from = found.index + found[0].length;
    add(run);
  }
  add({ ...PLAIN, text: text.slice(from) });
  return runs;
}

function lineTyped(said: string): Line {
  const [all = "", bullet, number, head = ""] = POINT.exec(said) ?? [];
  const mark = bullet ? "-" : number ? "1." : (head as Line["mark"]);
  return { mark, runs: runsOf(said.slice(all.length)) };
}

/** The lines of what was typed. */
export const linesTyped = (typed: string): Line[] => trimmed(typed.split(/\r?\n/).map(lineTyped));

/** What tells two texts apart. */
export const shapeOfLines = (lines: readonly Line[]) =>
  JSON.stringify(lines.map(({ mark, runs }) => [mark, ...runs.map((r) => [r.text, r.bold, r.italic, r.code, r.href])]));
