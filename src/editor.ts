// Opening a file in Antigravity (issue 543). It answers `antigravity-ide://file<absolute path>:<line>`, as Snuffish checked
// on their Mac on 2026-12-17; its docs name no scheme.

import { isAbsolute, relative, resolve } from "node:path";

/**
 * The link that opens `path`, relative to `folder`, in Antigravity at `line` (none: the file's top). Refuses a path
 * that leads out of `folder`, so a diff can't open a file elsewhere on the disk.
 */
export function editorLink(folder: string, path: string, line: number | null): string {
  const file = resolve(folder, path);
  const inside = relative(folder, file);
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside))
    throw new Error(`${path} isn't a file in ${folder}`);
  // Windows paths take forward slashes and a leading slash, as file URLs do.
  const slashed = file.replaceAll("\\", "/");
  const at = line !== null && line > 0 ? `:${line}` : "";
  return `antigravity-ide://file${encodeURI(slashed.startsWith("/") ? slashed : `/${slashed}`)}${at}`;
}
