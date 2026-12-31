// The links a coordinator names its sessions with, `[#42 Date filter](session:9f2c41d7)`, as the Markdown parser hands
// them over: each link as a component, and a list whose items begin with one as the coordinator's rows.

import type { BlockNode, InlineNode, MarkdownExtension, ParseOptions } from "@tanstack/markdown";
import { createContext, type ReactNode } from "react";
import type { RingState } from "../../ui/components/StatusRing.js";

const SCHEME = "session:";

/** The session a link names, as it is now. */
export interface LinkedSession {
  ring: RingState;
  /** What the ring says, for who can't see it: `Working`. */
  status: string;
  open: () => void;
  /** What MoonVane says of it under its line in the newest turn, as it is now; absent for nothing. */
  now?: ReactNode;
}

/** Finds the session a link names, null once it is gone. Null itself in any chat but a coordinator's. */
export const SessionLinksContext = createContext<((link: string) => LinkedSession | null) | null>(null);

/** Whether what is drawn stands in the newest turn. */
export const NewestTurnContext = createContext(false);

function component<T extends "component" | "inlineComponent", C>(type: T, name: string, children: C, link?: string) {
  const attributes: Record<string, string> = link === undefined ? {} : { link };
  return { type, name, tagName: `kd-${name}`, attributes, properties: attributes, children };
}

function linked(node: InlineNode): InlineNode {
  if (node.type === "strong" || node.type === "emphasis") return { ...node, children: node.children.map(linked) };
  if (node.type !== "link" || !node.href.startsWith(SCHEME)) return node;
  return component("inlineComponent", "session-link", node.children, node.href.slice(SCHEME.length));
}

/** The session that inline text begins with a link to; undefined for none. */
function firstLink([first]: readonly InlineNode[]): string | undefined {
  if (first?.type === "strong" || first?.type === "emphasis") return firstLink(first.children);
  return first?.type === "inlineComponent" && first.name === "session-link" ? first.attributes.link : undefined;
}

const linkOfItem = ([first]: readonly BlockNode[]) =>
  first?.type === "paragraph" ? firstLink(first.children) : undefined;

/** Text up to its first line break, and what stands after it. */
function atLineBreak(nodes: readonly InlineNode[]): [InlineNode[], InlineNode[]] {
  const at = nodes.findIndex((n) => n.type === "break" || (n.type === "text" && n.value.includes("\n")));
  const node = nodes[at];
  if (!node) return [[...nodes], []];
  const [before, after] = [nodes.slice(0, at), nodes.slice(at + 1)];
  if (node.type !== "text") return [before, after];
  const cut = node.value.indexOf("\n");
  const text = (value: string): InlineNode[] => (value ? [{ type: "text", value }] : []);
  return [
    [...before, ...text(node.value.slice(0, cut))],
    [...text(node.value.slice(cut + 1)), ...after],
  ];
}

/** An item as a row: its first line, the rest of that paragraph as its second one, and any more it holds. */
function rowOf(blocks: readonly BlockNode[]): BlockNode {
  const [first, ...more] = blocks;
  if (first?.type !== "paragraph") return component("component", "session-row", [...blocks]);
  const [line, second] = atLineBreak(first.children);
  const children: BlockNode[] = [{ ...first, children: line }];
  if (second.length > 0)
    children.push(component("component", "session-more", [{ type: "paragraph", children: second }]));
  return component("component", "session-row", [...children, ...more], linkOfItem(blocks));
}

const rowsOf = (node: BlockNode): BlockNode =>
  node.type === "list" && !node.ordered && node.items.some((item) => linkOfItem(item.children) !== undefined)
    ? component(
        "component",
        "session-rows",
        node.items.map((item) => rowOf(item.children)),
      )
    : node;

const extension: MarkdownExtension = {
  name: "session-links",
  transformInline: (nodes) => nodes.map(linked),
  transformDocument: (doc) => ({ ...doc, children: doc.children.map(rowsOf) }),
};

/** `options` that read a coordinator's links too; any other parser drops an address of a scheme it doesn't know. */
export const withSessionLinks = (options: Readonly<ParseOptions>): Readonly<ParseOptions> =>
  Object.freeze({
    ...options,
    extensions: [...(options.extensions ?? []), extension],
    urlTransform: (url: string, kind: "link" | "image", safe: string) =>
      kind === "link" && url.startsWith(SCHEME) ? url : (options.urlTransform?.(url, kind, safe) ?? safe),
  });
