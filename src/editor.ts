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
  // Each segment escaped whole, so a # or ? in a name can't end the path; the slashes and a drive's colon stay.
  const escaped = slashed
    .split("/")
    .map((part) => encodeURIComponent(part).replace(/^([A-Za-z])%3A$/, "$1:"))
    .join("/");
  return `antigravity-ide://file${escaped.startsWith("/") ? escaped : `/${escaped}`}${at}`;
}
