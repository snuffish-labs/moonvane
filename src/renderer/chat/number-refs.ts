// The bare numbers in what people wrote, as they stand in Markdown: `#12` and `!12` become links where the text's own
// place says what they are (`WrittenNumber`). Claude's text in a chat has no such place, so it isn't read for them.

import { type Reference, referencesIn } from "@moonvane/azure-devops/protocol";
import type { InlineNode, MarkdownExtension } from "@tanstack/markdown";

/**
 * A text in order, as its words and the numbers in it. `before` is the character it follows on its line: after a link
 * or a bold word, as in `**C**#7`, a number is no word of its own.
 */
export function splitNumbers(text: string, before: string): (string | Reference)[] {
  const parts: (string | Reference)[] = [];
  let from = 0;
  for (const found of referencesIn(before + text, [])) {
    const at = found.at - before.length;
    if (at > from) parts.push(text.slice(from, at));
    parts.push(found);
    from = at + `${found.sign}${found.id}`.length;
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

function numberNode({ sign, id }: Reference): InlineNode {
  const props = { sign, number: String(id) };
  return {
    ...{ type: "inlineComponent", name: "number-ref", tagName: "kd-number-ref", attributes: props, properties: props },
    children: [{ type: "text", value: `${sign}${id}` }],
  };
}

/** What a node ends with, which the next one follows. */
function endOf(node: InlineNode): string {
  if (node.type === "break") return "\n";
  if (node.type === "image") return node.alt.slice(-1);
  if ("value" in node) return node.value.slice(-1);
  const last = "children" in node ? node.children.at(-1) : undefined;
  return last ? endOf(last) : "";
}

function numbered(nodes: InlineNode[], start = ""): InlineNode[] {
  let before = start;
  return nodes.flatMap((node): InlineNode[] => {
    const follows = before;
    before = endOf(node) || before;
    if (node.type === "strong" || node.type === "emphasis" || node.type === "strike")
      return [{ ...node, children: numbered(node.children, follows) }];
    if (node.type !== "text") return [node];
    return splitNumbers(node.value, follows).map((part) =>
      typeof part === "string" ? { type: "text", value: part } : numberNode(part),
    );
  });
}

export const numberRefsExtension: MarkdownExtension = {
  name: "number-refs",
  transformInline: (nodes) => numbered(nodes),
};
