// Opening a file in Antigravity (issue 543). It answers `antigravity-ide://file<absolute path>:<line>`, as Snuffish checked
// on their Mac on 2026-12-17; its docs name no scheme.

import { lstatSync, readlinkSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

const MAX_SYMLINK_HOPS = 16;

function tryRealpath(p: string): string | null {
  try {
    return realpathSync(p);
  } catch {
    return null;
  }
}

/**
 * Resolves `target` on disk as far as it exists, following dangling symlinks too so a symlink inside `folder`
 * pointing to a not-yet-created path outside `folder` is still caught.
 */
function resolveRealTarget(target: string, hops = 0): string {
  if (hops > MAX_SYMLINK_HOPS) throw new Error("Too many symbolic links");
  const direct = tryRealpath(target);
  if (direct !== null) return direct;
  let cur = target;
  const tail: string[] = [];
  for (;;) {
    const link = lstatSync(cur, { throwIfNoEntry: false });
    if (link?.isSymbolicLink()) {
      const next = resolve(dirname(cur), readlinkSync(cur));
      const full = tail.length > 0 ? join(next, ...tail.reverse()) : next;
      return resolveRealTarget(full, hops + 1);
    }
    const real = tryRealpath(cur);
    if (real !== null) return tail.length > 0 ? join(real, ...tail.reverse()) : real;
    const parent = dirname(cur);
    if (parent === cur) return target;
    tail.push(relative(parent, cur));
    cur = parent;
  }
}

/**
 * Where `path`, relative to `folder`, is on disk. Refuses a path (including via symlinks when the folder exists on disk)
 * that leads out of `folder`, so a diff can't name a file elsewhere on the disk.
 */
export function fileIn(folder: string, path: string): string {
  const base = resolve(folder);
  const file = resolve(base, path);
  const inside = relative(base, file);
  if (inside === "" || inside.startsWith("..") || isAbsolute(inside))
    throw new Error(`${path} isn't a file in ${folder}`);
  const realFolder = tryRealpath(base);
  if (realFolder !== null) {
    let realTarget: string;
    try {
      realTarget = resolveRealTarget(file);
    } catch {
      throw new Error(`${path} isn't a file in ${folder}`);
    }
    const realInside = relative(realFolder, realTarget);
    if (realInside === "" || realInside.startsWith("..") || isAbsolute(realInside))
      throw new Error(`${path} isn't a file in ${folder}`);
  }
  return file;
}

/** The link that opens `path`, a file in `folder` as `fileIn` holds it, in Antigravity at `line` (none: the file's top). */
export function editorLink(folder: string, path: string, line: number | null): string {
  return antigravityLink(fileIn(folder, path), line);
}

/**
 * The link that opens a path Claude named in its own session (a surface's open-file, a file link in the chat). An
 * absolute path opens wherever it is, as long as it is a file: Claude can read the whole disk anyway (decision 0034).
 * A relative path stays inside `folder`, as `editorLink` holds it.
 */
export function sessionEditorLink(folder: string, path: string, line: number | null): string {
  if (!isAbsolute(path)) return editorLink(folder, path, line);
  if (!statSync(path, { throwIfNoEntry: false })?.isFile()) throw new Error(`${path} isn't a file`);
  return antigravityLink(resolve(path), line);
}

function antigravityLink(file: string, line: number | null): string {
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
