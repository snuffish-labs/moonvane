// The surface templates of a project and of the user (plan LB), as main knows them. No Electron import.

import { existsSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import {
  antigravityFingerprintsBeforeKit,
  antigravityTrustFingerprint,
} from "@moonvane/core/antigravity-folder-settings";
import { fingerprintsBeforeKit, holdsFor, trustedAlready, trustFingerprint } from "@moonvane/core/folder-settings";
import { worktreesOf } from "@moonvane/core/protocol";
import { KIT_DIR, kitFiles, listKit, listOwn } from "@moonvane/core/surface-kit";
import type { Settings } from "../../shared/settings.js";
import type { ProjectShelf, Shelves, Template } from "../../shared/templates.js";
import { allKeptBy, realFolder, usesKeptBy } from "./kept-by.js";

/**
 * The session host's flags for the user's own templates, in `library`, and for which templates a prompt lists, as
 * `settings` has it and by when each was last used (`uses`). A project's template is kept by its real path in the
 * repository, so one in a worktree MoonVane made of `repository` goes by the same choice and the same use, as the path
 * the session in `cwd` has it at.
 */
export function templateArgs(
  library: string,
  settings: Pick<Settings, "untoldTemplates" | "templatesTold" | "templatesToldMost" | "offerToSaveTemplate">,
  uses: Readonly<Record<string, number>>,
  cwd: string,
  repository: string | null,
): string[] {
  const [own, kit] = [realFolder(library), realFolder(kitOf(repository ?? cwd))];
  // The session knows each by the paths it is started with, which can go through a link: both shelves' to one folder.
  const here = (paths: readonly string[]) =>
    paths.flatMap((path) => [
      ...(dirname(path) === own ? [join(library, basename(path))] : []),
      ...(dirname(path) === kit ? [join(kitOf(cwd), basename(path))] : []),
    ]);
  const lastFirst = Object.entries(usesKeptBy(uses))
    .sort(([, a], [, b]) => b - a)
    .map(([path]) => path);
  return [
    "--own-templates",
    library,
    "--templates-most",
    String(settings.templatesTold === "none" ? 0 : settings.templatesToldMost),
    ...(settings.offerToSaveTemplate ? ["--offer-save-template"] : []),
    ...here(settings.templatesTold === "chosen" ? allKeptBy(settings.untoldTemplates) : []).flatMap((path) => [
      "--untold-template",
      path,
    ]),
    ...here(lastFirst).flatMap((path) => ["--used-template", path]),
  ];
}

/**
 * Whether the project settings of `folder`, as they are now, are ones the user had MoonVane remember, for the folder or
 * for it and its worktrees: what a new session there would start with and not ask. `worktreeOf` is the repository whose
 * worktree MoonVane made the folder as, which its trust is remembered for; null for any other folder. Stricter than a
 * session, which also goes by a yes on its own card, a plan's or a pull request's.
 */
export function remembersTrust(
  trusted: Readonly<Record<string, string>>,
  folder: string,
  worktreeOf: string | null = null,
): boolean {
  const whose = { worktreeOf, trustFor: null, trustedBefore: null };
  const map = new Map(Object.entries(trusted));
  const empty = new Map<string, string>();
  return (
    trustedAlready(folder, whose, map, empty, trustFingerprint(folder)) !== null ||
    trustedAlready(folder, whose, map, empty, antigravityTrustFingerprint(folder)) !== null
  );
}

/** What `trustedFolders` had at `key` when a folder's first template was saved, and what it is to have since. */
export type HeldTrust = { key: string; was: string; now: string };

/** The trust that holds in `folder`, which has no kit, as it is to be once a template makes its kit. */
function heldBeforeKit(trusted: Readonly<Record<string, string>>, folder: string): HeldTrust[] {
  const keys = [
    { key: folder, as: "folder" as const },
    { key: worktreesOf(realpathSync(folder)), as: "worktrees" as const },
  ];
  return keys.flatMap(({ key, as }) => {
    const was = trusted[key];
    if (was === undefined) return [];
    const candidates = [
      fingerprintsBeforeKit(folder, as),
      ...(as === "folder" ? [antigravityFingerprintsBeforeKit(folder)] : []),
    ];
    const additions = candidates.filter(({ now }) => holdsFor(was, now)).map(({ withKit }) => withKit);
    if (additions.length === 0) return [];
    const parts = [...new Set([...was.split(" ").filter(Boolean), ...additions])];
    return [{ key, was, now: parts.join(" ") }];
  });
}

/**
 * Has `write` put one new template in the kit of `folder`, and returns its file's name. Where that makes the kit, a
 * trust that was remembered right before holds on (decision 2933). Anything else that changed meanwhile asks again.
 */
export async function keepingTrust(
  folder: string,
  trust: { trusted: () => Readonly<Record<string, string>>; keepTrust: (held: HeldTrust[]) => Promise<void> },
  write: () => string,
): Promise<string> {
  const held = existsSync(kitOf(folder)) ? [] : heldBeforeKit(trust.trusted(), folder);
  const file = write();
  const { names } = kitFiles(folder);
  // A file beside it came from elsewhere, so this kit isn't only what you saved.
  if (held.length > 0 && names.length === 1 && names[0] === file) await trust.keepTrust(held);
  return file;
}

/** Where the templates of a project's shelf are. */
export const kitOf = (folder: string) => join(folder, KIT_DIR);

/** What the window lists of a file on the shelf in `dir`, with what MoonVane keeps of it outside the file. */
function kept(dir: string, untold: readonly string[], uses: Readonly<Record<string, number>>) {
  const [real, off, last] = [realFolder(dir), allKeptBy(untold), usesKeptBy(uses)];
  return (t: Omit<Template, "told" | "used">): Template => ({
    ...t,
    told: !off.includes(join(real, t.file)),
    used: last[join(real, t.file)] ?? null,
  });
}

/**
 * A project's shelf for the window. Nothing of a kit is read in a folder the user hasn't trusted. A worktree MoonVane
 * made of `worktreeOf` goes by the trust in that, and by what is kept of its templates there, as `templateArgs` does.
 */
export function projectShelf(
  folder: string,
  trusted: Readonly<Record<string, string>>,
  untold: readonly string[],
  uses: Readonly<Record<string, number>>,
  worktreeOf: string | null = null,
): ProjectShelf {
  const none = { folder, templates: [], macros: [], tokens: [], problems: [] };
  try {
    const { names, error } = kitFiles(folder);
    // Without a kit there is nothing to read, and so nothing to trust.
    if (names.length === 0 && error === null) return { ...none, trusted: true };
    if (!remembersTrust(trusted, folder, worktreeOf)) return { ...none, trusted: false };
    const kit = listKit(folder);
    const keptIn = kitOf(worktreeOf ?? folder);
    return { ...kit, folder, trusted: true, templates: kit.templates.map(kept(keptIn, untold, uses)) };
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
  uses: Readonly<Record<string, number>>,
): Shelves {
  const own = listOwn(library);
  return {
    own: own.templates.map(kept(library, untold, uses)),
    ownProblem: own.problem,
    projects: folders.map((folder) => projectShelf(folder, trusted, untold, uses)),
  };
}
