// Reads markdown into the editor's document, and remembers how each part of it was written.

import type { BlockContent, DefinitionContent, List, ListItem, PhrasingContent, Root, RootContent, Table } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import type { Mark, Node } from "prosemirror-model";
import { type Gap, marks, nodes, schema } from "./schema.js";

/** How a part was written: its text as it stood, what each of its lines after the first starts with, and what it follows. */
export type Written = { text: string; prefix: string; after?: Node | undefined };
/** Inline nodes that were written as one, such as a link with bold words in it, and the marks that were around them. */
type Run = { nodes: Node[]; text: string; around: readonly Mark[] };

export type Origin = {
  source: string;
  /** Keyed by the node itself: an edit makes a new one, so a node that is in here was not touched. */
  written: WeakMap<Node, Written>;
  /** By their first node, the longest first. */
  runs: WeakMap<Node, Run[]>;
  /** What stands before the first block and after the last. */
  head: string;
  tail: string;
  /** The line under each table's header, by the table's list of how its columns are set. */
  underHeader: WeakMap<object, string>;
  /** What links and footnotes in the text point to, which they aren't read as links without. */
  definitions: string[];
  /** The mark this text writes emphasis with. */
  emphasis: "*" | "_";
};

type Block = RootContent | BlockContent | DefinitionContent | ListItem;
type Placed = {
  position?: { start: { offset?: number | undefined }; end: { offset?: number | undefined } } | undefined;
};

/** Without the pass that looks for more addresses in the finished tree: what it makes has no place in the source. */
const EXTENSIONS = gfmFromMarkdown().map(({ transforms: _, ...extension }) => extension);

export const parse = (source: string): Root =>
  fromMarkdown(source, { extensions: [gfm()], mdastExtensions: EXTENSIONS });

function placeOf({ position }: Placed): [number, number] {
  const { start, end } = position ?? {};
  if (start?.offset === undefined || end?.offset === undefined) throw new Error("The parser gave a part no place");
  return [start.offset, end.offset];
}

/** A line without what the blocks around it put first. One that leaves some of it out is right too. */
function without(prefix: string, line: string): string {
  let at = 0;
  while (at < prefix.length && line[at] === prefix[at]) at++;
  return line.slice(at);
}

export const unprefixed = ({ text, prefix }: Written) =>
  text
    .split("\n")
    .map((line, i) => (i === 0 ? line : without(prefix, line)))
    .join("\n");

class Reader {
  readonly origin: Origin;
  constructor(source: string) {
    const emphasis =
      /(?<![\w_])_[^\s_][^_\n]*_(?![\w_])/.test(source) && !/(?<![\w*])\*[^\s*]/.test(source) ? "_" : "*";
    const maps = { written: new WeakMap(), runs: new WeakMap(), underHeader: new WeakMap() };
    this.origin = { source, ...maps, definitions: [], head: "", tail: "", emphasis };
  }

  read(): Node {
    const { source } = this.origin;
    const { children } = parse(source);
    const [first, last] = [children[0], children.at(-1)];
    if (!first || !last) {
      this.origin.head = source;
      return nodes.doc.create(null, nodes.paragraph.create());
    }
    this.origin.head = source.slice(0, placeOf(first)[0]);
    this.origin.tail = source.slice(placeOf(last)[1]);
    return nodes.doc.create(null, this.blocks(children, ""));
  }

  private blocks(children: readonly Block[], prefix: string): Node[] {
    let end: number | null = null;
    let after: Node | undefined;
    return children.map((child) => {
      const [from, to] = placeOf(child);
      const gap: Gap | null = end === null ? null : { text: this.origin.source.slice(end, from), prefix };
      end = to;
      const node = this.block(child, prefix, gap);
      this.origin.written.set(node, { text: this.origin.source.slice(from, to), prefix, after });
      after = node;
      return node;
    });
  }

  private block(child: Block, prefix: string, gap: Gap | null): Node {
    switch (child.type) {
      case "paragraph":
        return nodes.paragraph.create({ gap }, this.inline(child.children, prefix));
      case "heading":
        return nodes.heading.create({ gap, level: child.depth }, this.inline(child.children, prefix));
      case "blockquote":
        if (child.children.length === 0) break;
        return nodes.quote.create({ gap }, this.blocks(child.children, `${prefix}> `));
      case "list":
        return this.list(child, prefix, gap);
      case "listItem":
        return this.item(child, prefix, gap);
      case "code": {
        const info = [child.lang, child.meta].filter(Boolean).join(" ");
        return nodes.codeBlock.create({ gap, info }, child.value ? schema.text(child.value) : null);
      }
      case "thematicBreak":
        return nodes.rule.create({ gap });
      case "table":
        return this.table(child, prefix, gap);
    }
    const text = unprefixed({ text: this.origin.source.slice(...placeOf(child)), prefix });
    if (child.type === "definition" || child.type === "footnoteDefinition") this.origin.definitions.push(text);
    return nodes.source.create({ gap, text });
  }

  private list(list: List, prefix: string, gap: Gap | null): Node {
    const ordered = list.ordered === true;
    const items = this.blocks(list.children, prefix);
    const numbers = items.map((item) => Number.parseInt(item.attrs.lead, 10));
    const same = numbers.length > 1 && numbers.every((n) => n === numbers[0]);
    return nodes.list.create({ gap, ordered, start: list.start ?? 1, same }, items);
  }

  private item(item: ListItem, prefix: string, gap: Gap | null): Node {
    const { source } = this.origin;
    const [from, to] = placeOf(item);
    const mark = /^(?:[-*+]|\d+[.)])[ \t]*/.exec(source.slice(from, to))?.[0] ?? "- ";
    const checked = item.checked ?? null;
    const [first] = item.children;
    if (!first) return nodes.item.create({ gap, checked, lead: `${mark.trim()} ` }, nodes.paragraph.create());
    const [start] = placeOf(first);
    const lead = start === from + mark.length && !mark.includes("\t") ? mark : `${mark.trim()} `;
    // The parser counts the box as part of the first paragraph.
    if (checked !== null && first.position && source[start] === "[")
      first.position.start.offset = start + (/^\[.\]\s+/.exec(source.slice(start, to))?.[0].length ?? 0);
    const before = without(prefix, source.slice(source.lastIndexOf("\n", from - 1) + 1, from));
    const width = (before.trim() === "" ? before.length : 0) + lead.length;
    return nodes.item.create({ gap, checked, lead, width }, this.blocks(item.children, prefix + " ".repeat(width)));
  }

  private table(table: Table, prefix: string, gap: Gap | null): Node {
    const { source, written, underHeader } = this.origin;
    const align = table.align ?? [];
    underHeader.set(align, without(prefix, source.slice(...placeOf(table)).split("\n")[1] ?? ""));
    const rows = table.children.map((row, i) => {
      const cells = row.children.map((cell) => {
        const node = (i === 0 ? nodes.header : nodes.cell).create(null, this.inline(cell.children, prefix));
        const [from, to] = placeOf(cell);
        written.set(node, {
          text: source
            .slice(from, to)
            .replace(/^\|/, "")
            .replace(/(?<!\\)\|$/, ""),
          prefix,
        });
        return node;
      });
      const node = nodes.row.create(null, cells);
      written.set(node, { text: source.slice(...placeOf(row)), prefix });
      return node;
    });
    return nodes.table.create({ gap, align }, rows);
  }

  private inline(children: readonly PhrasingContent[], prefix: string, around: readonly Mark[] = []): Node[] {
    return children.flatMap((child) => {
      const made = this.phrase(child, prefix, around);
      const [first] = made;
      if (first) {
        const [from, to] = placeOf(child);
        const text = unprefixed({ text: this.origin.source.slice(from, to), prefix });
        this.origin.runs.set(first, [{ nodes: made, text, around }, ...(this.origin.runs.get(first) ?? [])]);
      }
      return made;
    });
  }

  private phrase(child: PhrasingContent, prefix: string, around: readonly Mark[]): Node[] {
    const within = (mark: Mark, inner: readonly PhrasingContent[]) => this.inline(inner, prefix, mark.addToSet(around));
    switch (child.type) {
      case "text":
        return child.value ? [schema.text(child.value, around)] : [];
      case "inlineCode":
        return child.value ? [schema.text(child.value, marks.code.create().addToSet(around))] : [];
      case "strong":
        return within(marks.strong.create(), child.children);
      case "emphasis":
        return within(marks.em.create(), child.children);
      case "delete":
        return within(marks.strike.create(), child.children);
      case "link":
        if (child.children.length === 0) break;
        return within(marks.link.create({ href: child.url, title: child.title ?? null }), child.children);
      case "image":
        return [nodes.image.create({ src: child.url, alt: child.alt ?? "", title: child.title ?? null }, null, around)];
      case "break":
        return [nodes.break.create(null, null, around)];
    }
    const text = unprefixed({ text: this.origin.source.slice(...placeOf(child)), prefix });
    return [nodes.inlineSource.create({ text }, null, around)];
  }
}

/** The document `source` holds, and how it was written. */
export function readMarkdown(source: string): { doc: Node; origin: Origin } {
  const reader = new Reader(source);
  const doc = reader.read();
  return { doc, origin: reader.origin };
}
