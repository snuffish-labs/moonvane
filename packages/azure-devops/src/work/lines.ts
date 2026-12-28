// The lines a text in HTML is written as (plan DO13): each stands for one of its lines, with Markdown's marks for the few
// looks it can have. A single line break is a new line, which Markdown itself doesn't say. Browser-safe: the editor reads
// and writes the same lines that main then sends.

const OPENS = /^(https?|mailto):/i;

export type Run = { text: string; bold: boolean; italic: boolean; code: boolean; href: string | null };
/**
 * `mark`: what stands before the line. A numbered line is "1." whatever its number, which `number` has: a list counts on
 * from its first line's.
 */
export type Line = { mark: "" | "-" | "1." | "#" | "##" | "###"; runs: Run[]; number?: number };

export const PLAIN: Omit<Run, "text"> = { bold: false, italic: false, code: false, href: null };

const isEmpty = ({ runs }: Line) => runs.every((r) => r.text.trim() === "");

/** Without the spaces HTML doesn't show at the ends of a line, and without empty lines and points at the text's ends. */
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

/** From no backslash to all of them. A name can have brackets, and is found only as it is written. */
const SAYS: readonly Say[] = [
  (text) => text,
  (text) => text.replace(/[\\`*]/g, "\\$&"),
  (text) => text.replace(/[\\`*[\]]/g, "\\$&"),
];
/** A point without words has no space after its mark once the text's ends are trimmed. */
const POINT = /^(?:([-*])|(\d{1,9})[.)]|(#{1,3}))(?: |$)/;

/** The number each line has in the list it is in; 0 outside one. */
function numbersOf(lines: readonly Line[]): number[] {
  const numbers: number[] = [];
  lines.forEach(({ mark, number = 1 }, i) => {
    numbers.push(mark !== "1." ? 0 : lines[i - 1]?.mark === mark ? (numbers[i - 1] ?? 0) + 1 : number);
  });
  return numbers;
}

/** A line's words, with a backslash before what would be read as a mark only where there is such a thing. */
function typedLine({ mark, runs }: Line, number: number): string {
  const before = mark === "1." ? `${number}. ` : mark && `${mark} `;
  const typed = SAYS.map((say) => {
    const said = runs.map((run) => typedRun(run, say)).join("");
    return before + (mark === "" ? said.replace(POINT, (point) => point.replace(/\S(?= ?$)/, "\\$&")) : said);
  });
  const shape = shapeOfLines([{ mark, runs, number }]);
  return typed.find((one) => shapeOfLines([lineTyped(one)]) === shape) ?? typed.at(-1) ?? "";
}

export function typedLines(lines: readonly Line[]): string {
  const numbers = numbersOf(lines);
  return lines.map((line, i) => typedLine(line, numbers[i] ?? 0)).join("\n");
}

/** Text that has no marks, such as Claude's, typed so that every sign in it stays the sign it is. */
export const typedPlain = (text: string): string =>
  typedLines(text.split(/\r?\n/).map((said) => ({ mark: "", runs: [{ ...PLAIN, text: said }] })));

const RUNS =
  /\\([\\`*[\]#.)-])|`([^`]+)`|\[((?:\\.|[^\]\\])+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|\*\*\*((?:\\.|[^*\\])+)\*\*\*|\*\*((?:\\.|[^*\\])+)\*\*|\*((?:\\.|[^*\s\\])(?:(?:\\.|[^*\\])*(?:\\.|[^*\s\\]))?)\*/g;
const unescaped = (text: string) => text.replace(/\\([\\`*[\]#.)-])/g, "$1");

/** The run a mark in the typed text stands for; null for a link to what isn't an address. */
function markedRun([, sign, code, name, href, both, bold, italic]: RegExpExecArray): Run | null {
  if (sign !== undefined) return { ...PLAIN, text: sign };
  if (code !== undefined) return { ...PLAIN, text: code, code: true };
  if (name !== undefined) {
    if (!href || !URL.canParse(href) || !OPENS.test(href)) return null;
    return { ...PLAIN, text: unescaped(name), href };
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
  return { mark, runs: runsOf(said.slice(all.length)), ...(number && { number: Number(number) }) };
}

/** The lines of what was typed. */
export const linesTyped = (typed: string): Line[] => trimmed(typed.split(/\r?\n/).map(lineTyped));

/** What tells two texts apart. */
export const shapeOfLines = (lines: readonly Line[]) => {
  const numbers = numbersOf(lines);
  return JSON.stringify(
    lines.map(({ mark, runs }, i) => [
      mark,
      numbers[i],
      ...runs.map((r) => [r.text, r.bold, r.italic, r.code, r.href]),
    ]),
  );
};

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
export const escaped = (s: string) => s.replace(/[&<>"]/g, (c) => ESCAPES[c] ?? c);

/** `opens` as nothing but a space, or nothing, is before it: HTML shows only the first of several spaces, and none at the start. */
function htmlRun({ text, bold, italic, code, href }: Run, opens: boolean): string {
  let html = escaped(text)
    .replace(/\t/g, "    ")
    .replace(opens ? /(?<=^| ) /g : /(?<= ) /g, "&nbsp;");
  if (code) html = `<code>${html}</code>`;
  if (href) html = `<a href="${escaped(href)}">${html}</a>`;
  if (italic) html = `<i>${html}</i>`;
  return bold ? `<b>${html}</b>` : html;
}

/** Stands for the words at a place while the text around them becomes HTML. No keyboard types it. */
const PLACED = /\uE000(\d+)\uE001/g;

/**
 * What was typed, as HTML. `placed`: HTML of their own for the words at some places, in order. The words of a link and
 * its address stay the words they are.
 */
export function typedHtml(typed: string, placed: readonly { at: number; words: string; html: string }[] = []): string {
  let text = "";
  let from = 0;
  placed.forEach(({ at, words }, i) => {
    text += `${typed.slice(from, at)}\uE000${i}\uE001`;
    from = at + words.length;
  });
  const lines = linesTyped(text + typed.slice(from));
  const back = (said: string) => said.replace(PLACED, (all, i) => placed[Number(i)]?.words ?? all);
  for (const run of lines.flatMap(({ runs }) => runs))
    if (run.href !== null) Object.assign(run, { text: back(run.text), href: back(run.href) });
  return htmlLines(lines).replace(PLACED, (all, i) => placed[Number(i)]?.html ?? all);
}

/** `typed` with spaces for its code and links, where a name or a number is no one's and nothing's. */
export const outsideCode = (typed: string): string =>
  typed.replace(/.+/g, (line) =>
    line.replace(RUNS, (all, ...found) => {
      const run = markedRun([all, ...found] as unknown as RegExpExecArray);
      return run?.code || run?.href ? " ".repeat(all.length) : all;
    }),
  );

const LISTS = { "-": "ul", "1.": "ol" } as const;

function htmlLines(lines: readonly Line[]): string {
  const numbers = numbersOf(lines);
  return lines
    .map(({ mark, runs }, at) => {
      const said = runs.map((run, i) => htmlRun(run, /^$|\s$/.test(runs[i - 1]?.text ?? ""))).join("");
      if (mark === "") return `<div>${said || "<br>"}</div>`;
      if (mark !== "-" && mark !== "1.") return `<h${mark.length}>${said}</h${mark.length}>`;
      const start = mark === "-" || numbers[at] === 1 ? "" : ` start="${numbers[at]}"`;
      const opens = lines[at - 1]?.mark === mark ? "" : `<${LISTS[mark]}${start}>`;
      return `${opens}<li>${said}</li>${lines[at + 1]?.mark === mark ? "" : `</${LISTS[mark]}>`}`;
    })
    .join("");
}
