// The two ways a text is kept that the editor reads and writes: markdown, and the lines of a text in HTML.

import { type Line, linesTyped, PLAIN, type Run, typedLines } from "@moonvane/azure-devops/protocol";
import type { Mark, Node } from "prosemirror-model";
import { safeHref } from "../parts/safe-href.js";
import { childrenOf } from "./inline.js";
import { readMarkdown } from "./read.js";
import { marks, nodes, schema } from "./schema.js";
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
  lines.forEach(({ mark, runs, number = 1 }, i) => {
    const text = runs.map((run) => schema.text(run.text, marksOf(run)));
    const last = blocks.at(-1);
    if (mark !== "-" && mark !== "1.") {
      const block = mark ? nodes.heading.create({ level: mark.length }, text) : nodes.paragraph.create(null, text);
      blocks.push(block);
      return;
    }
    const item = nodes.item.create(null, nodes.paragraph.create(null, text));
    if (last && lines[i - 1]?.mark === mark) blocks[blocks.length - 1] = last.copy(last.content.addToEnd(item));
    else blocks.push(nodes.list.create({ ordered: mark === "1.", start: number }, item));
  });
  return nodes.doc.create(null, blocks.length > 0 ? blocks : nodes.paragraph.create());
}

function runOf(node: Node): Run {
  const has = (type: Mark["type"]) => type.isInSet(node.marks);
  // A link and code take no other look in a line.
  const href = safeHref(has(marks.link)?.attrs.href ?? null);
  if (href !== null || has(marks.code)) return { ...PLAIN, text: node.text ?? "", href, code: href === null };
  return { ...PLAIN, text: node.text ?? "", bold: !!has(marks.strong), italic: !!has(marks.em) };
}

/** What stands in a line in place of a part that has no look there. */
function asText(node: Node): Node {
  if (node.type === nodes.inlineSource) return schema.text(node.attrs.text || " ");
  const { src, alt } = node.attrs;
  return node.type === nodes.image ? schema.text(alt || src, [marks.link.create({ href: src })]) : node;
}

/** The words of a block as lines of runs, with the spaces around italic and bold ones outside them. */
function runsIn(block: Node): Run[][] {
  const lines: Run[][] = [[]];
  for (const node of childrenOf(block)) {
    if (node.type === nodes.break) {
      lines.push([]);
      continue;
    }
    const run = runOf(asText(node));
    run.text.split("\n").forEach((text, i) => {
      if (i > 0) lines.push([]);
      lines.at(-1)?.push(...withSpacesOutside({ ...run, text }));
    });
  }
  return lines;
}

function withSpacesOutside(run: Run): Run[] {
  if (!run.bold && !run.italic) return run.text === "" ? [] : [run];
  const [, before = "", text = "", after = ""] = /^(\s*)([\s\S]*?)(\s*)$/.exec(run.text) ?? [];
  return [
    { ...PLAIN, text: before },
    { ...run, text },
    { ...PLAIN, text: after },
  ].filter((r) => r.text !== "");
}

/** The lines of all that has words in `parent`. `mark` is what its first line gets: a point's own. */
function linesOf(parent: Node, mark: Line["mark"] = ""): Line[] {
  return childrenOf(parent).flatMap((block, i): Line[] => {
    const own = i === 0 ? mark : "";
    if (block.type === nodes.source)
      return block.attrs.text.split("\n").map((text: string) => ({ mark: own, runs: [{ ...PLAIN, text }] }));
    if (block.type === nodes.list)
      return childrenOf(block).flatMap((item, at) =>
        linesOf(item, block.attrs.ordered ? "1." : "-").map((line) =>
          line.mark === "1." ? { ...line, number: block.attrs.start + at } : line,
        ),
      );
    if (!block.isTextblock) return linesOf(block, own);
    const head = block.type === nodes.heading ? ("#".repeat(Math.min(block.attrs.level, 3)) as Line["mark"]) : "";
    return runsIn(block).map((runs) => ({ mark: own || head, runs }));
  });
}

export const LINES: Format = {
  read: (text) => ({ doc: docOf(linesTyped(text)), write: (doc) => typedLines(linesOf(doc)) }),
  onlyLines: true,
};

/** `doc` with only what lines can hold: every block that has words, one line each. */
export const asLines = (doc: Node): Node => docOf(linesOf(doc));

/** Whether each point is one line, as a text in HTML has them. */
export const hasOnlyLines = (doc: Node): boolean =>
  childrenOf(doc).every(
    (block) =>
      block.type !== nodes.list ||
      childrenOf(block).every((item) => item.childCount === 1 && item.firstChild?.type === nodes.paragraph),
  );
