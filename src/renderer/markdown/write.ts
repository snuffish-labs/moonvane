// Writes the editor's document as markdown. What wasn't edited is copied from the text it was read from, so a changed
// word changes nothing else, and only an edited part is written anew.

import type { Node } from "prosemirror-model";
import { childrenOf, PLACES, writeInline } from "./inline.js";
import { type Origin, unprefixed } from "./read.js";
import { type Gap, nodes } from "./schema.js";

/** Every line after the first with what the blocks around it put first, and no spaces at the end of an empty one. */
const prefixed = (text: string, prefix: string) =>
  text
    .split("\n")
    .map((line, i) => (i === 0 ? line : line === "" ? prefix.trimEnd() : prefix + line))
    .join("\n");

/** Whether `next` can start on the line after `before`, and be read as a block of its own. */
function canFollow(before: Node, next: Node): boolean {
  // Raw HTML goes on to the next empty line, but a comment ends where it says.
  if (before.type === nodes.source) return /-->\s*$/.test(before.attrs.text);
  const ends: readonly unknown[] = [nodes.heading, nodes.rule, nodes.codeBlock];
  if (ends.includes(before.type)) return true;
  const starts: readonly unknown[] = [nodes.heading, nodes.quote, nodes.codeBlock];
  if (starts.includes(next.type)) return true;
  if (next.type === nodes.list) return before.type !== nodes.list && next.attrs.start === 1 && next.textContent !== "";
  if (next.type === nodes.source) return /^<[!/a-z]/i.test(next.attrs.text);
  return next.type === nodes.table && before.type === nodes.paragraph;
}

function fenced(code: Node): string {
  const text = code.textContent;
  const longest = Math.max(2, ...(text.match(/^\s*`{3,}/gm) ?? []).map((t) => t.trim().length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${code.attrs.info}\n${text}${text ? "\n" : ""}${fence}`;
}

const isBlank = (node: Node) =>
  node.type === nodes.paragraph && childrenOf(node).every((inner) => inner.type === nodes.break);

type Numbering = { mark: string; prefix: string; index: number; number: number };

class Writer {
  constructor(private readonly origin: Origin) {}

  document(doc: Node): string {
    const { source, head, tail } = this.origin;
    const wasEmpty = head === source;
    if (childrenOf(doc).every(isBlank)) return wasEmpty ? source : "";
    return (wasEmpty ? "" : head) + this.blocks(doc, "") + tail;
  }

  private blocks(parent: Node, prefix: string): string {
    const all = childrenOf(parent);
    // A line left empty between two blocks says nothing in markdown.
    const said = all.some((node) => !isBlank(node)) ? all.filter((node) => !isBlank(node)) : all.slice(0, 1);
    return said
      .map((node, i) => {
        const before = said[i - 1];
        const isTight = parent.type === nodes.item && node.type === nodes.list;
        return (before ? this.gap(before, node, { prefix, isTight }) : "") + this.block(node, prefix);
      })
      .join("");
  }

  /** What stands between two blocks: what did, where it still keeps them apart. */
  private gap(before: Node, node: Node, { prefix, isTight }: { prefix: string; isTight: boolean }): string {
    const gap: Gap | null = node.attrs.gap;
    const isApart = gap ? gap.text.split("\n").length > 2 : !isTight;
    const was = this.origin.written.get(node);
    // A line of dashes under a paragraph would make it a heading.
    const wasNext = was?.after === before || (node.type === nodes.rule && /^[*_]/.test(was?.text ?? ""));
    const holds = isApart || wasNext || node.type === nodes.item || canFollow(before, node);
    if (gap?.prefix === prefix && holds) return gap.text;
    return `${isApart || !holds ? `\n${prefix.trimEnd()}` : ""}\n${prefix}`;
  }

  /** A block as it was written, at the place it has now; null when it was edited. */
  private kept(node: Node, prefix: string): string | null {
    const was = this.origin.written.get(node);
    if (!was) return null;
    return was.prefix === prefix ? was.text : prefixed(unprefixed(was), prefix);
  }

  private block(node: Node, prefix: string): string {
    return this.kept(node, prefix) ?? this.anew(node, prefix);
  }

  private anew(node: Node, prefix: string): string {
    switch (node.type) {
      case nodes.heading:
        return `${"#".repeat(node.attrs.level)} ${writeInline(node, this.origin, PLACES.heading)}`.trimEnd();
      case nodes.quote:
        return `> ${this.blocks(node, `${prefix}> `)}`;
      case nodes.list:
        return this.list(node, prefix);
      case nodes.codeBlock:
        return prefixed(fenced(node), prefix);
      case nodes.rule:
        return "---";
      case nodes.table:
        return prefixed(this.table(node), prefix);
      case nodes.source:
        return prefixed(node.attrs.text, prefix);
      default:
        return prefixed(writeInline(node, this.origin, PLACES.paragraph), prefix);
    }
  }

  private list(list: Node, prefix: string): string {
    const { ordered, start, same } = list.attrs;
    const items = childrenOf(list);
    // Points that came from another list, or were of another kind, take the mark this one has.
    const leads = items.map((item) => String(item.attrs.lead ?? "").trim());
    const mark = leads.find((l) => l && /^\d/.test(l) === ordered)?.replace(/^\d+/, "") ?? (ordered ? "." : "-");
    return items
      .map((item, index) => {
        const before = items[index - 1];
        const gap = before ? this.gap(before, item, { prefix, isTight: true }) : "";
        return gap + this.item(item, { mark, prefix, index, number: same ? start : start + index });
      })
      .join("");
  }

  private item(item: Node, { mark, prefix, number }: Numbering): string {
    const { lead, width, checked } = item.attrs;
    const wanted = /^[.)]$/.test(mark) ? `${number}${mark}` : mark;
    const fits = lead?.trim() === wanted;
    const kept = fits ? this.kept(item, prefix) : null;
    if (kept !== null) return kept;
    const own = fits ? lead : `${wanted} `;
    const box = checked === null ? "" : checked ? "[x] " : "[ ] ";
    const said = this.blocks(item, prefix + " ".repeat((fits && width) || own.length));
    return said === "" ? (own + box).trimEnd() : own + box + said;
  }

  private table(table: Node): string {
    const { align } = table.attrs;
    const [header, ...rows] = childrenOf(table);
    const columns = header?.childCount ?? 0;
    const isSame = align.length === columns;
    const line = { left: ":--", right: "--:", center: ":-:" } as Record<string, string>;
    const under = Array.from({ length: columns }, (_, i) => line[align[i]] ?? "---").join(" | ");
    const [first, ...others] = [header, ...rows].map((row) => (row ? this.row(row, isSame) : ""));
    return [first, (isSame && this.origin.underHeader.get(align)) || `| ${under} |`, ...others].join("\n");
  }

  private row(row: Node, isSame: boolean): string {
    const was = this.origin.written.get(row);
    if (was && isSame) return was.text;
    const cells = childrenOf(row).map(
      (cell) => this.origin.written.get(cell)?.text ?? ` ${writeInline(cell, this.origin, PLACES.cell)} `,
    );
    return `|${cells.join("|")}|`;
  }
}

/** `doc` as markdown: the text it was read from, with what was edited in it. */
export const writeMarkdown = (doc: Node, origin: Origin): string => new Writer(origin).document(doc);
