// The surface templates of a project and of the user (plan LB), as main knows them. No Electron import.

import { realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { trustFingerprint, worktreeFingerprint } from "@moonvane/core/folder-settings";
import { worktreesOf } from "@moonvane/core/protocol";
import { KIT_DIR, kitFiles, listKit, listOwn } from "@moonvane/core/surface-kit";
import type { ProjectShelf, Shelves } from "../../shared/templates.js";

/**
 * The session host's flags for the user's own templates, in `library`, and for the ones Claude isn't told of. A
 * project's template is kept by its path in the repository, so one in a worktree MoonVane made of `repository` goes by
 * the same choice, as the path the session in `cwd` has it at.
 */
export function templateArgs(
  library: string,
  untold: readonly string[],
  cwd: string,
  repository: string | null,
): string[] {
  const kit = join(repository ?? cwd, KIT_DIR);
  const here = untold.flatMap((path) => {
    if (dirname(path) === library) return [path];
    return dirname(path) === kit ? [join(cwd, KIT_DIR, basename(path))] : [];
  });
  return ["--own-templates", library, ...here.flatMap((path) => ["--untold-template", path])];
}

/**
 * Whether the project settings of `folder`, as they are now, are ones the user had MoonVane remember, for the folder or
 * for it and its worktrees: what a new session there would start with and not ask. Stricter than a session, which also
 * goes by a yes on its own card, a plan's or a pull request's.
 */
export function remembersTrust(trusted: Readonly<Record<string, string>>, folder: string): boolean {
  const real = realpathSync(folder);
  return trusted[folder] === trustFingerprint(folder) || trusted[worktreesOf(real)] === worktreeFingerprint(real, real);
}

/** Where the templates of a project's shelf are. */
export const kitOf = (folder: string) => join(folder, KIT_DIR);

/** A project's shelf for the window. Nothing of a kit is read in a folder the user hasn't trusted. */
function projectShelf(
  folder: string,
  trusted: Readonly<Record<string, string>>,
  untold: readonly string[],
): ProjectShelf {
  const none = { folder, templates: [], macros: [], tokens: [], problems: [] };
  try {
    const { names, error } = kitFiles(folder);
    // Without a kit there is nothing to read, and so nothing to trust.
    if (names.length === 0 && error === null) return { ...none, trusted: true };
    if (!remembersTrust(trusted, folder)) return { ...none, trusted: false };
    const kit = listKit(folder);
    const templates = kit.templates.map((t) => ({ ...t, told: !untold.includes(join(kitOf(folder), t.file)) }));
    return { ...kit, folder, trusted: true, templates };
  } catch (err) {
    return { ...none, trusted: false, problems: [err instanceof Error ? err.message : String(err)] };
  }
}

/** Your own shelf, in `library`, and the shelf of each of `folders`, for the window. */
export function listShelves(
  library: string,
  folders: readonly string[],
  trusted: Readonly<Record<string, string>>,
  untold: readonly string[],
): Shelves {
  const own = listOwn(library);
  return {
    own: own.templates.map((t) => ({ ...t, told: !untold.includes(join(library, t.file)) })),
    ownProblem: own.problem,
    projects: folders.map((folder) => projectShelf(folder, trusted, untold)),
  };
}
