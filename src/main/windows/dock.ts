// Pure macOS Dock menu builder, `open-file` path resolver, and `second-instance` folder parser (MM6c).
// No Electron import here, so unit tests run directly against real temp directories.

import { realpathSync, statSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { dirFromArgv } from "../app/cli-launch.js";

export interface DockFolder {
  label: string;
  path: string;
}

export type DockMenuItem =
  | { label: string; enabled: boolean; action: "start"; folder: string }
  | { label: string; enabled: boolean; action: "none" }
  | { label: string; submenu: DockMenuItem[] };

/**
 * Resolves a path from Electron's `open-file` event via `realpathSync`: returns the directory itself when a folder
 * is dropped onto the Dock icon, or its parent directory when a file is dropped; null if invalid or missing.
 */
export function resolveOpenFileFolder(rawPath: string): string | null {
  if (rawPath.length === 0 || rawPath.includes("\0")) return null;
  try {
    const real = realpathSync(rawPath);
    const stat = statSync(real);
    if (stat.isDirectory()) return real;
    if (stat.isFile()) return dirname(real);
    return null;
  } catch {
    return null;
  }
}

/**
 * Extracts and validates `--dir <folder>` from a second Electron instance's `argv` against its `workingDirectory`.
 * Returns null when the second instance passed no `--dir` (so main simply focuses the window).
 */
export function folderFromSecondInstance(
  argv: readonly string[],
  workingDirectory: string,
): { dir: string } | { error: string } | null {
  const raw = dirFromArgv(argv);
  if (!raw) return null;
  const candidate = resolve(workingDirectory, raw);
  const stat = statSync(candidate, { throwIfNoEntry: false });
  if (!stat) return { error: `The project folder ${candidate} does not exist.` };
  if (!stat.isDirectory()) return { error: `${candidate} is a file, not a folder. Open a project folder.` };
  try {
    return { dir: realpathSync(candidate) };
  } catch (err) {
    return { error: `Could not open ${candidate}: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** How many folders the macOS Dock "New session in ▸" submenu lists at most. */
export const DOCK_RECENT_FOLDERS = 8;

/**
 * Combines active session folders and recent folders from Claude Code history into a deduplicated list for the Dock
 * menu, disambiguating duplicate folder names with their parent folder name.
 */
export function dockFolders(
  activeCwds: readonly string[],
  recent: readonly { path: string }[],
  limit = DOCK_RECENT_FOLDERS,
): DockFolder[] {
  const seen = new Set<string>();
  const paths: string[] = [];
  for (const raw of [...activeCwds, ...recent.map((r) => r.path)]) {
    if (!raw) continue;
    const normalized = resolve(raw);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    paths.push(normalized);
    if (paths.length >= limit) break;
  }
  const counts = new Map<string, number>();
  for (const p of paths) {
    const name = basename(p) || p;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return paths.map((p) => {
    const name = basename(p) || p;
    if ((counts.get(name) ?? 0) <= 1) return { label: name, path: p };
    const parent = basename(dirname(p));
    return { label: parent ? `${name} (${parent})` : p, path: p };
  });
}

/** Builds the macOS Dock menu descriptor ("New session in ▸") as plain data for main to turn into an Electron Menu. */
export function dockMenuFor(folders: readonly DockFolder[]): DockMenuItem[] {
  const submenu: DockMenuItem[] =
    folders.length > 0
      ? folders.map((f) => ({ label: f.label, enabled: true, action: "start" as const, folder: f.path }))
      : [{ label: "No recent folders", enabled: false, action: "none" as const }];
  return [{ label: "New session in", submenu }];
}

/**
 * Buffers `open-file` drops that arrive before Electron and `sessions` are ready, and dispatches drops immediately
 * once ready.
 */
export function createOpenFileQueue(onOpen: (dir: string) => void): {
  receive: (rawPath: string) => string | null;
  ready: () => string[];
} {
  let isReady = false;
  const pending: string[] = [];
  return {
    receive(rawPath: string): string | null {
      const dir = resolveOpenFileFolder(rawPath);
      if (!dir) return null;
      if (isReady) {
        onOpen(dir);
      } else if (!pending.includes(dir)) {
        pending.push(dir);
      }
      return dir;
    },
    ready(): string[] {
      isReady = true;
      return pending.splice(0, pending.length);
    },
  };
}
