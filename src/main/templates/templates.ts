// The surface templates of a project and of the user (plan LB), as main knows them. No Electron import.

import { basename, dirname, join } from "node:path";
import { KIT_DIR } from "@moonvane/core/surface-kit";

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
