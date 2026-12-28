// The document the markdown editor edits (plan ME): what GitHub's markdown can hold, and `source` for what it can't show.

import { type Attrs, type Mark, type Node, type NodeSpec, Schema } from "prosemirror-model";

/** The text between a block and the one before it, and what every line around it started with. */
export type Gap = { text: string; prefix: string };

const gap = { gap: { default: null } };
/** What prosemirror-tables asks of a cell. Markdown has none of it. */
const CELL = {
  content: "inline*",
  attrs: { colspan: { default: 1 }, rowspan: { default: 1 }, colwidth: { default: null } },
} satisfies NodeSpec;

export const schema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: { group: "block", content: "inline*", attrs: gap },
    heading: { group: "block", content: "inline*", attrs: { ...gap, level: { default: 2 } } },
    quote: { group: "block", content: "block+", attrs: gap },
    /** `same`: its points were all written with one number, which markdown counts up from. */
    list: {
      group: "block",
      content: "item+",
      attrs: { ...gap, ordered: { default: false }, start: { default: 1 }, same: { default: false } },
    },
    /** `lead`: the mark it starts with, "- " or "1. ". `width`: how far in its other lines are. */
    item: {
      content: "block+",
      attrs: { ...gap, checked: { default: null }, lead: { default: null }, width: { default: null } },
    },
    codeBlock: { group: "block", content: "text*", marks: "", code: true, attrs: { ...gap, info: { default: "" } } },
    rule: { group: "block", attrs: gap },
    table: { group: "block", content: "row+", tableRole: "table", attrs: { ...gap, align: { default: [] } } },
    row: { content: "(cell | header)+", tableRole: "row" },
    cell: { ...CELL, tableRole: "cell" },
    header: { ...CELL, tableRole: "header_cell" },
    /** Markdown the editor has no look for, such as a comment or a fold: it stays as it is written. */
    source: { group: "block", atom: true, attrs: { ...gap, text: { default: "" } } },
    text: { group: "inline" },
    image: { group: "inline", inline: true, attrs: { src: {}, alt: { default: "" }, title: { default: null } } },
    break: { group: "inline", inline: true },
    inlineSource: { group: "inline", inline: true, atom: true, attrs: { text: { default: "" } } },
  },
  marks: {
    link: { attrs: { href: {}, title: { default: null } }, inclusive: false },
    strong: {},
    em: {},
    strike: {},
    code: { code: true },
  },
});

/** The kinds of the schema, by name. */
export const { nodes, marks } = schema;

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
