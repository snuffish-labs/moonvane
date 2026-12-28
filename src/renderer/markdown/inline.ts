// Writes the text of a paragraph, a heading or a cell as markdown. Words that weren't edited are copied from the text
// they were read from.

import type { PhrasingContent } from "mdast";
import { gfmToMarkdown } from "mdast-util-gfm";
import { toMarkdown } from "mdast-util-to-markdown";
import { Fragment, type Mark, type Node } from "prosemirror-model";
import { type Origin, readMarkdown } from "./read.js";
import { marks, nodes, schema, shapeOf } from "./schema.js";

export const childrenOf = (node: Node): Node[] => Array.from({ length: node.childCount }, (_, i) => node.child(i));

type Level = { mark: Mark; to: number };

/** Of the marks that start at `at` and aren't open, the one that goes on longest, so the others stand in it. */
function widest(inner: readonly Node[], at: number, open: readonly Mark[]): Level | undefined {
  const fresh = inner[at]?.marks.filter((m) => m.type !== marks.code && !m.isInSet(open)) ?? [];
  return fresh
    .map((mark) => {
      const end = inner.findIndex((n, i) => i > at && !mark.isInSet(n.marks));
      return { mark, to: end === -1 ? inner.length : end };
    })
    .sort((a, b) => b.to - a.to)[0];
}

const sameMarks = (a: readonly Mark[], b: readonly Mark[]) => a.length === b.length && a.every((m) => m.isInSet(b));

const titled = (title: string | null) => (title ? ` "${title.replace(/["\\]/g, "\\$&")}"` : "");
const target = (url: string) => (/^$|[\s()<>]/.test(url) ? `<${url.replace(/[<>\n]/g, encodeURIComponent)}>` : url);

function codeSpan(text: string): string {
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((t) => t.length));
  const ticks = "`".repeat(longest + 1);
  const pad = /^`|`$|^ .*[^ ].* $/.test(text) ? " " : "";
  return ticks + pad + text + pad + ticks;
}

const ADDRESS = /((?:https?:\/\/|www\.)[^\s<]+)/;
/** The same, with the addresses in it as they are: one with a backslash in it is no link any more. */
const escapedAround = (text: string) =>
  text
    .split(ADDRESS)
    .map((part, i) => (i % 2 === 1 ? part : escaped(part)))
    .join("");

/**
 * Text with a backslash before all that markdown could read as a mark. An _ inside a word and a # before a number are
 * none, and GitHub finds no one named @a\_b.
 */
const escaped = (text: string) =>
  text
    .replace(/[\\`*[\]<~]|(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])|&(?=#?\w+;)/gu, "\\$&")
    .replace(/^(\s*)([-+>=]|#(?=#*(?:\s|$)))/gm, "$1\\$2")
    .replace(/^(\s*\d+)([.)])/gm, "$1\\$2");

const isPlain = (m: Mark) => m.type === marks.code || m.type === marks.link;

/** A mark can't start or end with a space, so spaces where marked words end go outside them, and are gone at a line's ends. */
function withSpacesOutside(inner: readonly Node[]): Node[] {
  return inner.flatMap((node, i) => {
    const [, before = "", said = "", after = ""] = /^(\s*)([\s\S]*?)(\s*)$/.exec(node.text ?? "") ?? [];
    const [last, next] = [inner[i - 1], inner[i + 1]];
    if (!node.isText || marks.code.isInSet(node.marks) || before + after === "") return [node];
    const goesOn = (beside: Node | undefined) =>
      node.marks.filter((m) => isPlain(m) || (beside && m.isInSet(beside.marks)));
    const parts = [
      { text: last ? before : "", on: goesOn(last) },
      { text: said, on: node.marks },
      { text: next ? after : "", on: goesOn(next) },
    ].filter(({ text }) => text !== "");
    // The node itself, where nothing moves, is what its words were read as.
    if (
      parts.map(({ text }) => text).join("") === node.text &&
      parts.every(({ on }) => on.length === node.marks.length)
    )
      return [node];
    return parts.map(({ text, on }) => schema.text(text, on));
  });
}

/** An address that stands in a text as itself is a link in markdown, whether or not it was made one. */
function withoutBareLinks(node: Node): Node {
  const link = marks.link.isInSet(node.marks);
  const isBare = link && ["", "http://", "mailto:"].some((scheme) => link.attrs.href === scheme + node.text);
  return isBare ? node.mark(link.removeFromSet(node.marks)) : node;
}

/** What a reader sees in a line of text. Markdown shows several spaces, and one at an end, as it likes. */
function seen(inner: readonly Node[]): string {
  const line = childrenOf(nodes.paragraph.create(null, Fragment.from(inner.map(withoutBareLinks))));
  const texts = line.map((node, i) => {
    if (!node.isText) return shapeOf(node);
    const text = (node.text ?? "").replace(/\s+/g, " ");
    const cut = i === 0 ? text.trimStart() : text;
    return shapeOf(schema.text((i === line.length - 1 ? cut.trimEnd() : cut) || " ", node.marks));
  });
  return JSON.stringify(texts);
}

/** The same as remark's tree, whose writer knows every rule about which marks can stand where. */
function phrasing(inner: readonly Node[], open: readonly Mark[] = []): PhrasingContent[] {
  const out: PhrasingContent[] = [];
  for (let at = 0; at < inner.length; ) {
    const level = widest(inner, at, open);
    const node = inner[at];
    if (level) {
      const { mark, to } = level;
      out.push(markedPhrase(mark, phrasing(inner.slice(at, to), [...open, mark])));
      at = to;
      continue;
    }
    if (node) out.push(leafOf(node));
    at++;
  }
  return out;
}

function markedPhrase({ type, attrs }: Mark, children: PhrasingContent[]): PhrasingContent {
  if (type === marks.link) return { type: "link", url: attrs.href, title: attrs.title, children };
  return { type: type === marks.strong ? "strong" : type === marks.em ? "emphasis" : "delete", children };
}

function leafOf(node: Node): PhrasingContent {
  if (node.type === nodes.break) return { type: "break" };
  if (node.type === nodes.image)
    return { type: "image", url: node.attrs.src, alt: node.attrs.alt, title: node.attrs.title };
  if (node.type === nodes.inlineSource) return { type: "html", value: node.attrs.text };
  const value = node.text ?? "";
  return marks.code.isInSet(node.marks) ? { type: "inlineCode", value } : { type: "text", value };
}

type Plain = (text: string) => string;

/** Where a text stands: as `wrap` puts it to be read alone, and with what `suit` has to change in it. */
type Place = { wrap: (text: string) => string; suit: (text: string) => string };
const oneLine = (text: string) => text.replace(/\\?\s*\n\s*/g, " ");
export const PLACES = {
  paragraph: { wrap: (text) => text, suit: (text) => text },
  heading: { wrap: (text) => `# ${text}`, suit: oneLine },
  cell: { wrap: (text) => `| ${text} |\n| --- |`, suit: (text) => oneLine(text).replace(/(?<!\\)\|/g, "\\|") },
} satisfies Record<string, Place>;

/** Without the one that keeps an address from being a link. */
const TO_MARKDOWN = (gfmToMarkdown().extensions ?? []).filter(
  ({ unsafe }) => !unsafe?.some(({ character }) => character === "@"),
);

/** A line break at the end of a block shows nothing, and markdown would read it as a backslash. */
function withoutLastBreaks(inner: readonly Node[]): Node[] {
  const last = inner.findLastIndex((node) => node.type !== nodes.break);
  return inner.slice(0, last + 1);
}

/**
 * The text of a block. It gets no more escapes than it needs: it is written first as it reads, then with every mark in
 * the edited words escaped, and last as remark writes it, until it is read back as what stands in the editor.
 */
export function writeInline(block: Node, origin: Origin, { wrap, suit }: Place): string {
  const inner = withSpacesOutside(withoutLastBreaks(childrenOf(block)));
  const meant = seen(inner.filter((n) => suit !== oneLine || n.type !== nodes.break));
  const definitions = origin.definitions.map((d) => `\n\n${d}`).join("");
  const isRead = (text: string) => {
    const [first, ...rest] = childrenOf(readMarkdown(wrap(text) + definitions).doc);
    if (!first || rest.length !== origin.definitions.length) return false;
    const said = first.type === nodes.table ? first.firstChild?.firstChild : first;
    return said?.isTextblock === true && said.type !== nodes.codeBlock && seen(childrenOf(said)) === meant;
  };
  const as = (plain: Plain) => suit(phrases(inner, [], origin, plain));
  const first = as((text) => text);
  if (isRead(first)) return first;
  const second = as(escapedAround);
  if (isRead(second)) return second;
  const third = as(escaped);
  if (isRead(third)) return third;
  const paragraph = { type: "paragraph" as const, children: phrasing(inner) };
  return suit(toMarkdown(paragraph, { extensions: TO_MARKDOWN, emphasis: origin.emphasis }).trimEnd());
}

function phrases(inner: readonly Node[], open: readonly Mark[], origin: Origin, plain: Plain): string {
  let text = "";
  for (let at = 0; at < inner.length; ) {
    const node = inner[at];
    if (!node) break;
    const kept = origin.runs
      .get(node)
      ?.find((run) => sameMarks(run.around, open) && run.nodes.every((n, i) => n === inner[at + i]));
    const level = kept ? undefined : widest(inner, at, open);
    if (kept) text += kept.text;
    else if (level)
      text += marked(level.mark, phrases(inner.slice(at, level.to), [...open, level.mark], origin, plain), origin);
    else text += leaf(node, plain);
    at = kept ? at + kept.nodes.length : (level?.to ?? at + 1);
  }
  return text;
}

function marked({ type, attrs }: Mark, text: string, { emphasis }: Origin): string {
  if (type === marks.link) return `[${text}](${target(attrs.href)}${titled(attrs.title)})`;
  const sign = type === marks.strong ? "**" : type === marks.strike ? "~~" : emphasis;
  return sign + text + sign;
}

function leaf(node: Node, plain: Plain): string {
  const { src, alt, title, text } = node.attrs;
  if (node.type === nodes.break) return "\\\n";
  if (node.type === nodes.inlineSource) return text;
  if (node.type === nodes.image) return `![${escaped(alt)}](${target(src)}${titled(title)})`;
  const said = node.text ?? "";
  return marks.code.isInSet(node.marks) ? codeSpan(said) : plain(said);
}
