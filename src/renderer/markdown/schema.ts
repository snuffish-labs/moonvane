// The document the markdown editor edits (plan ME): what GitHub's markdown can hold, and `source` for what it can't show.

import { type Attrs, type DOMOutputSpec, type Mark, type Node, type NodeSpec, Schema } from "prosemirror-model";
import { safeHref } from "../parts/safe-href.js";

/** The text between a block and the one before it, and what every line around it started with. */
export type Gap = { text: string; prefix: string };

const gap = { gap: { default: null } };
const EYE_OFF = [
  "M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49",
  "M14.084 14.158a3 3 0 0 1-4.242-4.242",
  "M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143",
  "m2 2 20 20",
];
const SVG = "http://www.w3.org/2000/svg";
/** Lucide's crossed-out eye: what stands there shows to no one who reads the text. */
const HIDDEN: DOMOutputSpec = [
  `${SVG} svg`,
  {
    ...{ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "aria-hidden": "true" },
    ...{ "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round" },
  },
  ...EYE_OFF.map((d): DOMOutputSpec => [`${SVG} path`, { d }]),
];
/** What a reader sees of markdown that is kept as it is written: a comment's words, or its first line. */
function sourceLabel(text: string): DOMOutputSpec {
  const comment = /^<!--([\s\S]*?)-->\s*$/.exec(text)?.[1]?.trim();
  const [line = "", ...more] = (comment ?? text).split("\n");
  const says = `${line}${more.length > 0 ? " …" : ""}`;
  const attrs = { class: "kd-prose-source", title: text };
  return comment === undefined ? ["span", attrs, says] : ["span", attrs, HIDDEN, `hidden comment · ${says}`];
}
/** The box of a task, which a click ticks. */
const box = (checked: boolean): DOMOutputSpec => [
  "span",
  {
    ...{ class: "kd-prose-box", contenteditable: "false", role: "checkbox", "aria-label": "Done" },
    "aria-checked": String(checked),
  },
];
/** Whether a pasted point is a task, and one that is done; null for any other point. */
function checkedIn(li: HTMLElement): boolean | null {
  if (li.dataset.checked) return li.dataset.checked === "true";
  const input = li.querySelector<HTMLInputElement>(":scope > input[type=checkbox], :scope > p > input[type=checkbox]");
  return input && input.checked;
}
/** A line break in the text is one a reader sees, as GitHub shows it. In what is pasted as HTML it is a space. */
const BREAKS = { whitespace: "pre" } satisfies Partial<NodeSpec>;
const pasted = (tag: string) => ({ tag, preserveWhitespace: false }) as const;
/** What prosemirror-tables asks of a cell. Markdown has none of it. */
const CELL = {
  content: "inline*",
  attrs: { colspan: { default: 1 }, rowspan: { default: 1 }, colwidth: { default: null } },
  isolating: true,
} satisfies NodeSpec;

export const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: {
      ...{ group: "block", content: "inline*", attrs: gap, ...BREAKS },
      parseDOM: [pasted("p")],
      toDOM: () => ["p", 0],
    },
    heading: {
      ...{ group: "block", content: "inline*", attrs: { ...gap, level: { default: 2 } }, defining: true, ...BREAKS },
      parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({ ...pasted(`h${level}`), attrs: { level } })),
      toDOM: (node) => [`h${node.attrs.level}`, 0],
    },
    quote: {
      ...{ group: "block", content: "block+", attrs: gap, defining: true },
      parseDOM: [{ tag: "blockquote" }],
      toDOM: () => ["blockquote", 0],
    },
    /** `same`: its points were all written with one number, which markdown counts up from. */
    list: {
      group: "block",
      content: "item+",
      attrs: { ...gap, ordered: { default: false }, start: { default: 1 }, same: { default: false } },
      parseDOM: [
        { tag: "ul" },
        { tag: "ol", getAttrs: (ol) => ({ ordered: true, start: (ol as HTMLOListElement).start }) },
      ],
      toDOM: ({ attrs }) => (attrs.ordered ? ["ol", { start: attrs.start }, 0] : ["ul", 0]),
    },
    /** `lead`: the mark it starts with, "- " or "1. ". `width`: how far in its other lines are. */
    item: {
      content: "block+",
      attrs: { ...gap, checked: { default: null }, lead: { default: null }, width: { default: null } },
      defining: true,
      parseDOM: [{ tag: "li", getAttrs: (li) => ({ checked: checkedIn(li) }) }],
      toDOM: ({ attrs: { checked } }) =>
        checked === null ? ["li", 0] : ["li", { "data-checked": String(checked) }, box(checked), ["div", 0]],
    },
    codeBlock: {
      ...{ group: "block", content: "text*", marks: "", code: true, defining: true },
      attrs: { ...gap, info: { default: "" } },
      parseDOM: [{ tag: "pre", preserveWhitespace: "full", getAttrs: (pre) => ({ info: pre.dataset.info ?? "" }) }],
      toDOM: ({ attrs }) => ["pre", { "data-info": attrs.info }, ["code", 0]],
    },
    rule: { group: "block", attrs: gap, parseDOM: [{ tag: "hr" }], toDOM: () => ["hr"] },
    table: {
      ...{ group: "block", content: "row+", tableRole: "table", isolating: true },
      attrs: { ...gap, align: { default: [] } },
      parseDOM: [{ tag: "table" }],
      toDOM: () => ["div", { class: "kd-prose-table" }, ["table", ["tbody", 0]]],
    },
    row: {
      ...{ content: "(cell | header)+", tableRole: "row" },
      parseDOM: [{ tag: "tr" }],
      toDOM: () => ["tr", 0],
    },
    cell: { ...CELL, tableRole: "cell", parseDOM: [pasted("td")], toDOM: () => ["td", 0] },
    header: { ...CELL, tableRole: "header_cell", parseDOM: [pasted("th")], toDOM: () => ["th", 0] },
    /** Markdown the editor has no look for, such as a comment or a fold: it stays as it is written. */
    source: {
      ...{ group: "block", atom: true, attrs: { ...gap, text: { default: "" } } },
      parseDOM: [{ tag: "div[data-source]", getAttrs: (div) => ({ text: div.dataset.source ?? "" }) }],
      toDOM: ({ attrs }) => ["div", { "data-source": attrs.text }, sourceLabel(attrs.text)],
    },
    text: { group: "inline" },
    image: {
      ...{ group: "inline", inline: true, attrs: { src: {}, alt: { default: "" }, title: { default: null } } },
      parseDOM: [
        {
          tag: "img[src], span[data-src]",
          getAttrs: (img) => {
            // A picture pasted as its own bytes has no address that markdown could hold.
            const src = safeHref(img.dataset.src ?? img.getAttribute("src"));
            return src !== null && { src, alt: img.dataset.alt ?? img.getAttribute("alt") ?? "" };
          },
        },
      ],
      toDOM: ({ attrs }) => [
        "span",
        { class: "kd-prose-picture", "data-src": attrs.src, "data-alt": attrs.alt, title: attrs.src },
        attrs.alt || "Picture",
      ],
    },
    break: { group: "inline", inline: true, parseDOM: [{ tag: "br" }], toDOM: () => ["br"] },
    inlineSource: {
      ...{ group: "inline", inline: true, atom: true, attrs: { text: { default: "" } } },
      parseDOM: [{ tag: "span[data-source]", getAttrs: (span) => ({ text: span.dataset.source ?? "" }) }],
      toDOM: ({ attrs }) => ["span", { "data-source": attrs.text }, sourceLabel(attrs.text)],
    },
  },
  marks: {
    link: {
      ...{ attrs: { href: {}, title: { default: null } }, inclusive: false },
      parseDOM: [
        {
          tag: "a[href], a[data-href]",
          getAttrs: (a) => {
            const href = a.dataset.href ?? safeHref(a.getAttribute("href"));
            return href !== null && { href, title: a.dataset.title ?? null };
          },
        },
      ],
      // Only an address that may open is one here; any other still shows as a link.
      toDOM: ({ attrs: { href, title } }) => [
        "a",
        { href: safeHref(href), "data-href": href, "data-title": title, title: href },
        0,
      ],
    },
    strong: {
      parseDOM: [{ tag: "strong" }, { tag: "b", getAttrs: (b) => b.style.fontWeight !== "normal" && null }],
      toDOM: () => ["strong", 0],
    },
    em: { parseDOM: [{ tag: "em" }, { tag: "i" }], toDOM: () => ["em", 0] },
    strike: { parseDOM: [{ tag: "del" }, { tag: "s" }], toDOM: () => ["del", 0] },
    code: { code: true, parseDOM: [{ tag: "code" }], toDOM: () => ["code", 0] },
  },
});

/** The kinds of the schema, by name. */
export const { nodes, marks } = schema;

/** The blocks with no line beside them to go on writing on. */
export const BARE: ReadonlySet<unknown> = new Set([nodes.table, nodes.codeBlock, nodes.source, nodes.rule]);

const FORMAT = new Set(["gap", "lead", "width", "same", "colspan", "rowspan", "colwidth"]);

/** What an attribute says to a reader, without how it is written. */
const attrsOf = (attrs: Attrs) => Object.entries(attrs).filter(([name]) => !FORMAT.has(name));
const marksOf = (node: Node) => node.marks.map((m: Mark) => [m.type.name, attrsOf(m.attrs)]);

/** What a reader sees of a document or a part of it, to tell two apart by. */
export function shapeOf(node: Node): unknown {
  const inner: unknown[] = [];
  node.forEach((child) => {
    inner.push(shapeOf(child));
  });
  return [node.type.name, attrsOf(node.attrs), marksOf(node), node.isText ? node.text : inner];
}
