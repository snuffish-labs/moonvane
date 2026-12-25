import type { FileDiff } from "@moonvane/core";

/** A line of a diff, with its numbers before and after. */
export const line = (kind: "context" | "add" | "del", text: string, old?: number, now?: number) => ({
  kind,
  text,
  ...(old === undefined ? {} : { old }),
  ...(now === undefined ? {} : { new: now }),
});
/** A file with one hunk of `lines`, and as many added and removed as is said of it. */
export const file = (
  path: string,
  status: FileDiff["status"],
  added: number,
  removed: number,
  lines = [line("add", "", undefined, 1)],
): FileDiff => ({
  path,
  status,
  binary: false,
  added,
  removed,
  blob: `blob-${path}`,
  hunks: [{ oldStart: 1, oldLines: removed, newStart: 1, newLines: added, section: "", lines }],
});
