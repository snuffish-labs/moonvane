// MoonVane DSL mockup-to-code links: the `source` prop on frames and parts, and the files a reply's changes belong to.

import type { DslNode, SurfaceReply } from "./ast.js";
import { collectOptions, findPartInOption } from "./state.js";

export type PathLine = { path: string; line: number | null };

/** Splits `path:line` (or the first line of `path:10-20`); a path without a line has null. */
export function splitPathLine(text: string): PathLine {
  const match = /^(.+?):([1-9]\d*)(?:-\d+)?$/.exec(text.trim());
  const [, path = "", line = ""] = match ?? [];
  return match ? { path, line: Number(line) } : { path: text.trim(), line: null };
}

function ownSource(node: DslNode): string | null {
  const source = node.props.source;
  return source?.kind === "string" || source?.kind === "ident" ? source.value : null;
}

/**
 * The source file behind each node `reply` changes: the nearest `source` at or above an edited, commented or mixed
 * node, and for token changes every frame's own, since tokens restyle all frames. Nodes without one are left out.
 */
export function sourcesOf(surface: DslNode, reply: SurfaceReply): Record<string, string> {
  const nearest = new Map<string, string>();
  const frames: string[] = [];
  const visit = (node: DslNode, above: string | null): void => {
    const own = ownSource(node);
    const source = own ?? above;
    if (node.id && source) nearest.set(node.id, source);
    if (node.id && own && node.kind === "frame") frames.push(node.id);
    for (const child of node.children) visit(child, source);
  };
  visit(surface, null);

  const options = collectOptions(surface);
  const mixed = Object.entries(reply.mix ?? {}).flatMap(([part, optionId]) => {
    const option = options.get(optionId);
    return (option && findPartInOption(option, part)?.id) ?? [];
  });
  const targets = [
    ...(reply.edits ?? []).map((e) => e.target),
    ...(reply.comments ?? []).map((c) => c.target),
    ...mixed,
    ...(reply.tokens ? frames : []),
  ];

  const sources: Record<string, string> = {};
  for (const target of targets) {
    // A target inside `each` or on a code line adds `[1]` or `:4-6` after the node's id.
    const source = nearest.get(target) ?? nearest.get(target.replace(/[[:].*$/, ""));
    if (source) sources[target] = source;
  }
  return sources;
}
