// A work item's text as you edit it (plan DO13): the HTML Azure DevOps keeps becomes lines with Markdown's marks, and
// goes back as HTML. Only for a text that comes back as it was: any other is edited in Azure DevOps.

import type { RichText } from "@moonvane/azure-devops/protocol";
import { parsed, safeHref } from "./RichText.js";

type Run = { text: string; bold: boolean; italic: boolean; code: boolean; href: string | null };
/** `mark`: what stands before the line. A numbered line is "1." whatever its number. */
type Line = { mark: "" | "-" | "1." | "#" | "##" | "###"; runs: Run[] };

const PLAIN: Omit<Run, "text"> = { bold: false, italic: false, code: false, href: null };
const STYLES: Record<string, Partial<Run>> = {
  b: { bold: true },
  strong: { bold: true },
  i: { italic: true },
  em: { italic: true },
  code: { code: true },
  span: {},
};
const HEADS: Record<string, Line["mark"]> = { h1: "#", h2: "##", h3: "###" };

class CannotKeep extends Error {}

/** Whether the element looks as its name says. Azure DevOps' own editor adds the box-sizing. */
const isBare = (el: Element) =>
  [...el.attributes].every(
    ({ name, value }) =>
      name === "class" || name === "href" || (name === "style" && /^\s*(box-sizing:[^;]*;?\s*)?$/.test(value)),
  );

/** The lines read so far; `line` is the one more text goes on, until something ends it. */
type Page = { lines: Line[]; line: Line | null };

function open(page: Page, mark: Line["mark"] = ""): Line {
  const line = { mark, runs: [] };
  page.lines.push(line);
  page.line = line;
  return line;
}

function addText(page: Page, { textContent }: Node, style: Omit<Run, "text">): void {
  // HTML shows line breaks and several spaces as one space.
  const shown = (textContent ?? "").replace(/[ \t\r\n]+/g, " ");
  // A space that doesn't break shows, so it is a line where nothing else is.
  if (page.line === null && (shown === "" || shown === " ")) return;
  const text = shown.replace(/\u00a0/g, " ");
  const { runs } = page.line ?? open(page);
  const last = runs.at(-1);
  if (last && looksOf(last) === looksOf({ ...style, text })) last.text += text;
  else runs.push({ ...style, text });
}

const looksOf = ({ bold, italic, code, href }: Run) => JSON.stringify([bold, italic, code, href]);

/** What an element does to the text in it; null for one that would be lost. */
function styleOf(el: Element): Partial<Run> | null {
  if (!isBare(el)) return null;
  if (el.localName !== "a") return STYLES[el.localName] ?? null;
  const href = safeHref(el.getAttribute("href"));
  return href === null ? null : { href };
}

function addInline(page: Page, node: Node, style: Omit<Run, "text">): void {
  if (node.nodeType === Node.TEXT_NODE) addText(page, node, style);
  if (!(node instanceof Element)) return;
  if (node.localName === "br") {
    // The one that ends a line only shows that the line is there.
    if (page.line === null) open(page);
    page.line = null;
    return;
  }
  const more = styleOf(node);
  if (!more) throw new CannotKeep(node.localName);
  for (const child of node.childNodes) addInline(page, child, { ...style, ...more });
}

function addList(page: Page, list: Element): void {
  for (const li of list.children) {
    if (li.localName !== "li" || !isBare(li)) throw new CannotKeep(li.localName);
    addMarked(page, list.localName === "ol" ? "1." : "-", li);
  }
}

/** A point or a heading, which is one line here. */
function addMarked(page: Page, mark: Line["mark"], el: Element): void {
  const before = page.lines.length;
  open(page, mark);
  for (const child of el.childNodes) addInline(page, child, PLAIN);
  if (page.lines.length > before + 1) throw new CannotKeep(el.localName);
}

const BLOCKS = new Set(["div", "p", "ul", "ol", ...Object.keys(HEADS)]);

function addBlock(page: Page, el: Element): void {
  const tag = el.localName;
  const head = HEADS[tag];
  if (!isBare(el)) throw new CannotKeep(tag);
  page.line = null;
  if (tag === "ul" || tag === "ol") addList(page, el);
  else if (head) {
    addMarked(page, head, el);
  } else addAll(page, el);
  // A paragraph stands apart from what follows it.
  if (tag === "p" && el.nextElementSibling) open(page);
  page.line = null;
}

function addAll(page: Page, within: Element): void {
  for (const child of within.childNodes) {
    if (child instanceof Element && BLOCKS.has(child.localName)) addBlock(page, child);
    else addInline(page, child, PLAIN);
  }
}

/** The lines of an HTML text. Throws at anything they can't hold, such as a table or a picture. */
function linesOf(html: string): Line[] {
  const page: Page = { lines: [], line: null };
  addAll(page, parsed(html));
  return trimmed(page.lines);
}

const isEmpty = ({ mark, runs }: Line) => mark === "" && runs.every((r) => r.text.trim() === "");

/** Without the spaces HTML doesn't show at the ends of a line, and without empty lines at the text's ends. */
function trimmed(lines: Line[]): Line[] {
  for (const line of lines) {
    const last = line.runs.at(-1);
    if (last) last.text = last.text.trimEnd();
    line.runs = line.runs.filter((r) => r.text !== "");
  }
  const first = lines.findIndex((l) => !isEmpty(l));
  return first === -1 ? [] : lines.slice(first, lines.findLastIndex((l) => !isEmpty(l)) + 1);
}

function typedRun({ text, bold, italic, code, href }: Run): string {
  if (code) return `\`${text}\``;
  if (href) return `[${text}](${href})`;
  const marks = `${bold ? "**" : ""}${italic ? "*" : ""}`;
  return `${marks}${text}${marks}`;
}

function typedOf(lines: Line[]): string {
  let number = 0;
  return lines
    .map(({ mark, runs }) => {
      number = mark === "1." ? number + 1 : 0;
      const before = mark === "1." ? `${number}. ` : mark && `${mark} `;
      return before + runs.map(typedRun).join("");
    })
    .join("\n");
}

const RUNS = /`([^`]+)`|\[([^\]]+)\]\(([^()\s]+)\)|\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|\*([^*\s](?:[^*]*[^*\s])?)\*/g;

/** The run a mark in the typed text stands for; null for a link to what isn't an address. */
function markedRun([, code, name, href, both, bold, italic]: RegExpExecArray): Run | null {
  if (code !== undefined) return { ...PLAIN, text: code, code: true };
  if (name !== undefined) {
    const address = safeHref(href ?? null);
    return address === null ? null : { ...PLAIN, text: name, href: address };
  }
  const text = both ?? bold ?? italic ?? "";
  return { ...PLAIN, text, bold: italic === undefined, italic: bold === undefined };
}

function runsOf(text: string): Run[] {
  const runs: Run[] = [];
  let from = 0;
  const plain = (to: number) => to > from && runs.push({ ...PLAIN, text: text.slice(from, to) });
  for (const found of text.matchAll(RUNS)) {
    const run = markedRun(found);
    if (!run) continue;
    plain(found.index);
    from = found.index + found[0].length;
    runs.push(run);
  }
  plain(text.length);
  return runs;
}

const POINT = /^(?:([-*])|(\d+[.)])|(#{1,3})) /;

/** The lines of what was typed. */
function readTyped(typed: string): Line[] {
  const lines = typed.split(/\r?\n/).map((said): Line => {
    const [all = "", bullet, number, head = ""] = POINT.exec(said) ?? [];
    const mark = bullet ? "-" : number ? "1." : (head as Line["mark"]);
    return { mark, runs: runsOf(said.slice(all.length)) };
  });
  return trimmed(lines);
}

/** What tells two texts apart. */
const shapeOf = (lines: Line[]) =>
  JSON.stringify(lines.map(({ mark, runs }) => [mark, ...runs.map((r) => [r.text, r.bold, r.italic, r.code, r.href])]));

/** The text to edit, or null for one with something in it that would be lost. */
export function toEdit(text: RichText | null): string | null {
  if (!text) return "";
  if (text.format === "markdown") return text.named ? null : text.text;
  try {
    const lines = linesOf(text.text);
    const typed = typedOf(lines);
    return shapeOf(readTyped(typed)) === shapeOf(lines) ? typed : null;
  } catch (err) {
    if (err instanceof CannotKeep) return null;
    throw err;
  }
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escaped = (s: string) => s.replace(/[&<>"]/g, (c) => ESCAPES[c] ?? c);

function htmlRun({ text, bold, italic, code, href }: Run): string {
  // HTML shows only the first of several spaces.
  let html = escaped(text).replace(/(?<=^| ) /g, "&nbsp;");
  if (code) html = `<code>${html}</code>`;
  if (href) html = `<a href="${escaped(href)}">${html}</a>`;
  if (italic) html = `<i>${html}</i>`;
  return bold ? `<b>${html}</b>` : html;
}

/** What was typed, in the format the item has the text in. */
export function fromEdit(typed: string, format: RichText["format"]): string {
  if (format === "markdown") return typed.trimEnd();
  const lines = readTyped(typed);
  return lines
    .map(({ mark, runs }, at) => {
      const said = runs.map(htmlRun).join("");
      if (mark === "") return `<div>${said || "<br>"}</div>`;
      if (mark.startsWith("#")) return `<h${mark.length}>${said}</h${mark.length}>`;
      const tag = mark === "-" ? "ul" : "ol";
      const starts = lines[at - 1]?.mark === mark ? "" : `<${tag}>`;
      return `${starts}<li>${said}</li>${lines[at + 1]?.mark === mark ? "" : `</${tag}>`}`;
    })
    .join("");
}
