// The path MoonVane keeps something of a template by: your choice of what Claude is told, and when you last used it.
// Links are followed, so a folder opened through one and a worktree, which knows it by its real path, find the same.
// No Electron import, so tests use real folders.

import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";

/** `folder` by its real path, as far as it is there: what was kept of a folder that is gone stays as it was written. */
export const realFolder = (folder: string): string =>
  existsSync(folder) ? realpathSync(folder) : join(realFolder(dirname(folder)), basename(folder));

/** What the template's file at `path` is kept by. */
export const keptBy = (path: string): string => join(realFolder(dirname(path)), basename(path));

/** The templates kept at `paths` by their real paths, each once: an entry from before can have a link's. */
export const allKeptBy = (paths: readonly string[]): string[] => [...new Set(paths.map(keptBy))];

/** When each template was last used, by its real path: the last of its uses, where a link's path had one of its own. */
export function usesKeptBy(uses: Readonly<Record<string, number>>): Record<string, number> {
  const last: Record<string, number> = {};
  for (const [path, at] of Object.entries(uses)) last[keptBy(path)] = Math.max(at, last[keptBy(path)] ?? 0);
  return last;
}
