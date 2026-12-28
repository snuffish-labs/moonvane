// A work item's text as you edit it (plan DO13): the HTML Azure DevOps keeps becomes lines with Markdown's marks, and
// goes back as HTML. Only for a text that comes back as it was: any other is edited in Azure DevOps.

import {
  escaped,
  firstNamed,
  isOneNamed,
  keptText,
  type Line,
  linesTyped,
  NOBODY,
  outsideCode,
  PLAIN,
  type RichText,
  type Run,
  shapeOfLines,
  shownMarkdown,
  trimmed,
  typedHtml,
  typedLines,
} from "@moonvane/azure-devops/protocol";
import type { Signs } from "../../markdown/Field.js";
import { safeHref } from "../../parts/safe-href.js";
import { parsed } from "./RichText.js";

const STYLES: Record<string, Partial<Run>> = {
  b: { bold: true },
  strong: { bold: true },
  i: { italic: true },
  em: { italic: true },
  code: { code: true },
  span: {},
};
const HEADS: Record<string, Line["mark"]> = { h1: "#", h2: "##", h3: "###" };

/** What a text has that would be lost here, as its button says it. */
class CannotKeep extends Error {}
const LOST: Record<string, string> = {
  img: "a picture",
  table: "a table",
  pre: "a block of code",
  blockquote: "a quote",
};
const FORMATTING = "formatting";
const cannotKeep = (el: Element) => new CannotKeep(LOST[el.localName] ?? FORMATTING);

/** Whether the element looks as its name says. Azure DevOps' own editor adds the box-sizing. */
const isBare = (el: Element) =>
  [...el.attributes].every(
    ({ name, value }) =>
      name === "class" ||
      (name === "start" && el.localName === "ol" && /^\d{1,9}$/.test(value)) ||
      name === "href" ||
      (name === "style" && /^\s*(box-sizing:[^;]*;?\s*)?$/.test(value)),
  );

/** An item a text links or someone it names: by the words it shows, and in the HTML that says which item or who it is. */
type Mention = { words: string; html: string };
const MENTION = "data-vss-mention";

/** An element's mention; null for one that has more to it than its words. */
function mentionOf(el: Element): Mention | null {
  const words = (el.textContent ?? "").replace(/\s+/g, " ").trim();
  const isPlain = [...el.querySelectorAll("*")].every((within) => within.localName === "span" && isBare(within));
  if (el.localName !== "a" || words === "" || !isPlain) return null;
  const [href, mention] = ["href", MENTION].map((name) => escaped(el.getAttribute(name) ?? ""));
  return { words, html: `<a href="${href}" ${MENTION}="${mention}">${escaped(words)}</a>` };
}

/** Where `typed` has the words of a mention, in order. The same words are the same mention. */
function placesOf(typed: string, mentions: readonly Mention[]) {
  const words = [...new Set(mentions.map((m) => m.words))].sort((a, b) => b.length - a.length);
  if (words.length === 0) return [];
  const literal = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const found = outsideCode(typed).matchAll(
    new RegExp(`(?<![\\p{L}\\p{N}])(?:${literal})(?![-_]?[\\p{L}\\p{N}]|[.,]\\d)`, "gu"),
  );
  return [...found].flatMap(({ 0: said, index: at }) => {
    const mention = mentions.find((m) => m.words === said);
    return mention ? [{ at, ...mention }] : [];
  });
}

/** The lines read so far; `line` is the one more text goes on, until something ends it. */
type Page = { lines: Line[]; line: Line | null; mentions: Mention[] };

function open(page: Page, mark: Line["mark"] = ""): Line {
  const line = { mark, runs: [] };
  page.lines.push(line);
  page.line = line;
  return line;
}

function addText(page: Page, { textContent }: Pick<Node, "textContent">, style: Omit<Run, "text">): void {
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
  const mention = node.hasAttribute(MENTION) ? mentionOf(node) : null;
  if (mention) {
    page.mentions.push(mention);
    addText(page, { textContent: mention.words }, style);
    return;
  }
  if (node.localName === "ul" || node.localName === "ol") throw new CannotKeep("a list in a list");
  const more = styleOf(node);
  if (!more) throw cannotKeep(node);
  for (const child of node.childNodes) addInline(page, child, { ...style, ...more });
}

function addList(page: Page, list: Element): void {
  const first = page.lines.length;
  for (const li of list.children) {
    if (li.localName !== "li" || !isBare(li)) throw cannotKeep(li);
    addMarked(page, list.localName === "ol" ? "1." : "-", li);
  }
  const start = list.getAttribute("start");
  const line = page.lines[first];
  if (start === null || !line) return;
  // Two lists in a row are one here, which counts on.
  if (page.lines[first - 1]?.mark === "1.") throw new CannotKeep("two numbered lists in a row");
  line.number = Number(start);
}

/** A point or a heading, which is one line here. */
function addMarked(page: Page, mark: Line["mark"], el: Element): void {
  const before = page.lines.length;
  open(page, mark);
  for (const child of el.childNodes) addInline(page, child, PLAIN);
  if (page.lines.length > before + 1) throw new CannotKeep("a point or a heading of more than one line");
}

const BLOCKS = new Set(["div", "p", "ul", "ol", ...Object.keys(HEADS)]);

function addBlock(page: Page, el: Element): void {
  const tag = el.localName;
  const head = HEADS[tag];
  if (!isBare(el)) throw cannotKeep(el);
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

/** The text to edit, or what it has that would be lost. */
export function toEdit(text: RichText | null): { typed: string } | { lost: string } {
  if (!text) return { typed: "" };
  if (text.format === "markdown") {
    const kept = keptText(text).trimEnd().toLowerCase();
    if (fromEdit(text.text, "markdown", [text]).toLowerCase() === kept) return { typed: text.text };
    // Whom it names shows without a name, so two of them can't be told apart.
    return { lost: isOneNamed(kept) ? `a name and the words ${NOBODY}` : "the names of more than one person" };
  }
  const page: Page = { lines: [], line: null, mentions: [] };
  try {
    addAll(page, parsed(text.text));
  } catch (err) {
    if (err instanceof CannotKeep) return { lost: err.message };
    throw err;
  }
  const lines = trimmed(page.lines);
  const typed = typedLines(lines);
  if (shapeOfLines(linesTyped(typed)) !== shapeOfLines(lines)) return { lost: FORMATTING };
  const htmlOf = (mentions: readonly Mention[]) => mentions.map((m) => m.html).join();
  if (htmlOf(placesOf(typed, page.mentions)) !== htmlOf(page.mentions))
    return { lost: "a link and the same words without it" };
  return { typed };
}

/** A text of an item from how it is kept there. */
export const richOf = (format: RichText["format"], kept: string): RichText =>
  format === "markdown" ? shownMarkdown(kept) : { format, text: kept };

const mentionsOf = (html: string): Mention[] =>
  [...parsed(html).querySelectorAll(`[${MENTION}]`)].flatMap((el) => mentionOf(el) ?? []);

/** What `was` links and names. Markdown has only ids, so whom it names has no name here. */
function keptIn(was: RichText | null): Mention[] {
  if (was?.format === "html") return mentionsOf(was.text);
  const id = was?.kept && firstNamed(was.kept);
  return id ? [{ words: NOBODY, html: `@<${id}>` }] : [];
}

/** Whether the same words name or link something else in one of the texts, so that they can't be put in one. */
export function isAmbiguous(texts: readonly (RichText | null)[]): boolean {
  const kept = texts.flatMap(keptIn);
  return kept.some((a) => kept.some((b) => a.words === b.words && a.html.toLowerCase() !== b.html.toLowerCase()));
}

/** What was typed, in the format the item has the text in. What `were` link or name stays so where its words still are. */
export function fromEdit(typed: string, format: RichText["format"], were: readonly (RichText | null)[]): string {
  const places = placesOf(typed, were.filter((was) => was?.format === format).flatMap(keptIn));
  if (format === "html") return typedHtml(typed, places);
  const text = places.reduceRight(
    (said, { at, words, html }) => said.slice(0, at) + html + said.slice(at + words.length),
    typed,
  );
  return text.trimEnd();
}

/** Where a text being written has what `were` link and name, for its field to mark. */
export function markedOf(were: readonly (RichText | null)[]): Signs["marked"] {
  const kept = were.flatMap(keptIn);
  return (said) => placesOf(said, kept).map(({ at, words }) => ({ from: at, to: at + words.length }));
}
