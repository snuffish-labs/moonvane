import type { DiffLine, FileDiff } from "@moonvane/core/diff";

/** A file's changes: `lines` as a diff has them, each starting with +, - or a space, from line 1. */
export function diffOf(path: string, lines: string[], extra: Partial<FileDiff> = {}): FileDiff {
  let at = 0;
  let was = 0;
  const parsed = lines.map((l): DiffLine => {
    const text = l.slice(1);
    if (l.startsWith("+")) return { kind: "add", text, new: ++at };
    if (l.startsWith("-")) return { kind: "del", text, old: ++was };
    return { kind: "context", text, old: ++was, new: ++at };
  });
  const count = (kind: DiffLine["kind"]) => parsed.filter((l) => l.kind === kind).length;
  return {
    ...{ path, status: "modified", binary: false, added: count("add"), removed: count("del"), blob: null },
    hunks: [{ oldStart: 1, oldLines: was, newStart: 1, newLines: at, section: "", lines: parsed }],
    ...extra,
  };
}
