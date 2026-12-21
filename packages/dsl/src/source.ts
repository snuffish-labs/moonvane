// MoonVane DSL mockup-to-code links: the `source` prop on frames and parts, and the files a reply's changes belong to.

import type { DslNode, SurfaceReply } from "./ast.js";
import { collectOptions, findPartInOption } from "./state.js";

export type PathLine = { path: string; line: number | null };

/** Splits `path:line`, leaving out a range's end (`path:10-20`) or a column (`path:12:5`); without a line it is null. */
export function splitPathLine(text: string): PathLine {
  const match = /^(.+?):([1-9]\d*)(?:[-:]\d+)?$/.exec(text.trim());
  const [, path = "", line = ""] = match ?? [];
  return match ? { path, line: Number(line) } : { path: text.trim(), line: null };
}

function ownSource(node: DslNode): string | null {
  const source = node.props.source;
  return source?.kind === "string" || source?.kind === "ident" ? source.value : null;
}

/** What a target on an `each` item or a code line adds after the node's id: `[1]`, `:4-6` or both. */
const TARGET_SUFFIX = /(?:\[\d+\])*(?::\d+(?:-\d+)?)?$/;

/**
 * The source file behind each node `reply` changes: the nearest `source` at or above an edited, commented or pinned node, for a
 * mixed part both the picked option's own and the one mixed in, and for token changes each frame's, except in options
 * the user passed over. Nodes without one are left out.
 */
export function sourcesOf(surface: DslNode, reply: SurfaceReply): Record<string, string> {
  const nearest = new Map<string, string>();
  const frames: string[] = [];
  const picks = reply.pick ?? [];
  const visit = (node: DslNode, above: string | null, passedOver: boolean): void => {
    const own = ownSource(node);
    const source = own ?? above;
    if (node.id && source) nearest.set(node.id, source);
    if (node.id && own && node.kind === "frame" && !passedOver) frames.push(node.id);
    const optionPassed = node.kind === "option" && picks.length > 0 && !picks.includes(node.id ?? "");
    for (const child of node.children) visit(child, source, passedOver || optionPassed);
  };
  visit(surface, null, false);

  const options = collectOptions(surface);
  const mixed = Object.entries(reply.mix ?? {}).flatMap(([part, optionId]) => {
    return [...picks, optionId].flatMap((id) => {
      const option = options.get(id);
      return (option && findPartInOption(option, part)?.id) ?? [];
    });
  });
  const targets = [
    ...(reply.edits ?? []).map((e) => e.target),
    ...(reply.comments ?? []).map((c) => c.target),
    ...(reply.pins ?? []).map((p) => p.target),
    ...mixed,
    ...(reply.tokens ? frames : []),
  ];

  const sources: Record<string, string> = {};
  for (const target of targets) {
    const source = nearest.get(target) ?? nearest.get(target.replace(TARGET_SUFFIX, ""));
    if (source) sources[target] = source;
  }
  return sources;
}
