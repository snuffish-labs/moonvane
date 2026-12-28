// The two ways a text is kept that the editor reads and writes: markdown, and the lines of a text in HTML.

import type { Mark, Node } from "prosemirror-model";
import { childrenOf } from "./inline.js";
import { readMarkdown } from "./read.js";
import { marks, nodes, schema } from "./schema.js";
import { type Line, linesTyped, PLAIN, type Run, typedLines } from "./typed-lines.js";
import { writeMarkdown } from "./write.js";

export type Format = {
  /** The document of a text, and what writes one that was edited from it. */
  read: (text: string) => { doc: Node; write: (doc: Node) => string };
  /** Only lines, headings, points and a few looks for words: what a text in HTML can be edited as. */
  onlyLines: boolean;
};

export const MARKDOWN: Format = {
  read: (text) => {
    const { doc, origin } = readMarkdown(text);
    return { doc, write: (edited) => writeMarkdown(edited, origin) };
  },
  onlyLines: false,
};

function marksOf({ bold, italic, code, href }: Run): Mark[] {
  return [
    ...(href === null ? [] : [marks.link.create({ href })]),
    ...(bold ? [marks.strong.create()] : []),
    ...(italic ? [marks.em.create()] : []),
    ...(code ? [marks.code.create()] : []),
  ];
}

function docOf(lines: readonly Line[]): Node {
  const blocks: Node[] = [];
  lines.forEach(({ mark, runs }, i) => {
    const text = runs.map((run) => schema.text(run.text, marksOf(run)));
    const last = blocks.at(-1);
    if (mark !== "-" && mark !== "1.") {
      const block = mark ? nodes.heading.create({ level: mark.length }, text) : nodes.paragraph.create(null, text);
      blocks.push(block);
      return;
    }
    const item = nodes.item.create(null, nodes.paragraph.create(null, text));
    if (last && lines[i - 1]?.mark === mark) blocks[blocks.length - 1] = last.copy(last.content.addToEnd(item));
    else blocks.push(nodes.list.create({ ordered: mark === "1." }, item));
  });
  return nodes.doc.create(null, blocks.length > 0 ? blocks : nodes.paragraph.create());
}

function runOf(node: Node): Run {
  const has = (type: Mark["type"]) => type.isInSet(node.marks);
  // A link and code take no other look in a line.
  const href: string | null = has(marks.link)?.attrs.href ?? null;
  if (href !== null || has(marks.code)) return { ...PLAIN, text: node.text ?? "", href, code: href === null };
  return { ...PLAIN, text: node.text ?? "", bold: !!has(marks.strong), italic: !!has(marks.em) };
}

/** The words of a block as runs, with those that look alike in one, and the spaces around italic ones outside them. */
function runsIn(block: Node): Run[] {
  return childrenOf(block)
    .filter((node) => node.isText)
    .map(runOf)
    .flatMap((run) => {
      if (!run.bold && !run.italic) return [run];
      const [, before = "", text = "", after = ""] = /^(\s*)([\s\S]*?)(\s*)$/.exec(run.text) ?? [];
      return [
        { ...PLAIN, text: before },
        { ...run, text },
        { ...PLAIN, text: after },
      ].filter((r) => r.text !== "");
    });
}

const linesOf = (doc: Node): Line[] =>
  childrenOf(doc).flatMap((block): Line[] => {
    if (block.type === nodes.heading)
      return [{ mark: "#".repeat(block.attrs.level) as Line["mark"], runs: runsIn(block) }];
    if (block.type !== nodes.list) return [{ mark: "", runs: runsIn(block) }];
    return childrenOf(block).map((item) => ({
      mark: block.attrs.ordered ? "1." : "-",
      runs: item.firstChild ? runsIn(item.firstChild) : [],
    }));
  });

export const LINES: Format = {
  read: (text) => ({ doc: docOf(linesTyped(text)), write: (doc) => typedLines(linesOf(doc)) }),
  onlyLines: true,
};

/** `doc` with only what lines can hold: every block that has words, one line each. */
export function asLines(doc: Node): Node {
  const lines: Line[] = [];
  doc.descendants((block, _, parent) => {
    if (block.type === nodes.source) lines.push({ mark: "", runs: [{ ...PLAIN, text: block.attrs.text }] });
    if (!block.isTextblock) return true;
    const isFirst = parent?.type === nodes.item && parent.firstChild === block;
    const [first] = linesOf(nodes.doc.create(null, isFirst ? nodes.paragraph.create(null, block.content) : block));
    const mark = isFirst ? "-" : ((first?.mark.slice(0, 3) ?? "") as Line["mark"]);
    lines.push({ mark, runs: first?.runs ?? [] });
    return false;
  });
  return docOf(lines);
}
