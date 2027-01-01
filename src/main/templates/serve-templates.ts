// The templates' IPC (plan LB3): the window lists the shelves, reads one template and changes one. main.ts gives it
// Electron's side.

import { existsSync, type FSWatcher, watch } from "node:fs";
import { basename, join } from "node:path";
import {
  describeTemplate,
  duplicateTemplate,
  KIT_FILES,
  moveTemplate,
  readTemplate,
  renameTemplate,
  templatePath,
} from "@moonvane/core/surface-kit";
import type { ShelfRef, TemplateRef } from "../../shared/templates.js";
import { worktreeOf, worktreeRepository } from "../coordinator/worktrees.js";
import type { TemplateUses } from "./template-uses.js";
import { type HeldTrust, keepingTrust, kitOf, listShelves, projectShelf, remembersTrust } from "./templates.js";
import { besideRepository, treeAt } from "./worktree-shelf.js";

/** How long changes to a shelf's files are gathered before the window hears of them: a save is several. */
const GATHER_MS = 100;

const fieldsOf = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};

/** A shelf the window names, checked where it enters main; its folder is checked when it is used. */
function shelfOf(value: unknown): ShelfRef {
  const { shelf, folder } = fieldsOf(value);
  if (shelf === "own") return { shelf };
  if (shelf !== "project" || typeof folder !== "string")
    throw new Error("A template is on a project's shelf or your own");
  return { shelf, folder };
}

function refOf(value: unknown): TemplateRef {
  const { file } = fieldsOf(value);
  if (typeof file !== "string") throw new Error("A template is named by its shelf and its file");
  return { ...shelfOf(value), file };
}

function textOf(value: unknown, what: string): string {
  if (typeof value !== "string") throw new Error(`${what} must be text`);
  return value;
}

/** The folder of a shelf, and the folder its templates are kept by in `untoldTemplates` and the record of uses. */
type Shelf = { dir: string; keys: string };

export function serveTemplates(deps: {
  handle: (channel: string, answer: (...args: unknown[]) => unknown) => void;
  /** The folder of your own templates. */
  library: string;
  /** The folders you worked in, newest first: the projects whose shelves the window lists. */
  projects: () => Promise<string[]>;
  /** The folder MoonVane makes its worktrees in. */
  worktrees: string;
  /** `trustedFolders` and `untoldTemplates` of the settings, as they are now. */
  trusted: () => Readonly<Record<string, string>>;
  /** Has a folder's trust hold on over the template that made its kit. */
  keepTrust: (held: HeldTrust[]) => Promise<void>;
  untold: () => readonly string[];
  /** A folder the window names, refused unless main handed it out. */
  folder: (cwd: unknown) => string;
  hand: (folders: readonly string[]) => void;
  /** Changes `untoldTemplates` from what it is when the change's turn comes. */
  changeUntold: (change: (now: readonly string[]) => string[]) => Promise<void>;
  /** When each template was last used, kept by its file's path. */
  uses: Pick<TemplateUses, "now" | "used" | "moved">;
  /** Moves a file to the system's trash, where the user can get it back. */
  trash: (path: string) => Promise<void>;
  /** Tells the window that a shelf's files changed. */
  changed: () => void;
  /** A shelf can't be followed any more. */
  failed: (err: unknown) => void;
}): { close: () => void } {
  const { handle, library, projects, worktrees, trusted, untold, changeUntold, uses, trash, folder, hand } = deps;
  const { changed, failed } = deps;
  const watchers = new Map<string, FSWatcher>();
  /** The worktrees the window asked for, until they are gone: each one's shelf, and where git keeps its `HEAD`. */
  const trees = new Map<string, { kit: string | null; git: string | null }>();
  /** The folders that couldn't be followed when last tried. */
  const unfollowed = new Set<string>();
  let gathering: NodeJS.Timeout | null = null;
  const unfollow = (dir: string) => {
    watchers.get(dir)?.close();
    watchers.delete(dir);
  };
  const tell = () => {
    gathering ??= setTimeout(() => {
      gathering = null;
      changed();
    }, GATHER_MS);
  };
  /**
   * Follows the folders the window has a list of, and no others. One that isn't there yet is followed once it lists. Of
   * the folders in `heads` only `HEAD` counts, which says the branch: git writes its other files there all the time.
   */
  const follow = (shelves: readonly string[], heads: readonly string[]) => {
    const dirs = [...shelves, ...heads];
    for (const dir of watchers.keys()) if (!dirs.includes(dir)) unfollow(dir);
    for (const dir of dirs.filter((d) => !watchers.has(d) && existsSync(d))) {
      const heard = (_event: string, name: string | null) => {
        // A folder that was removed is followed anew when it is back and listed.
        if (!existsSync(dir)) unfollow(dir);
        if (!heads.includes(dir) || name === "HEAD") tell();
      };
      const gone = (err: unknown) => {
        unfollow(dir);
        failed(err);
      };
      try {
        watchers.set(dir, watch(dir, heard).on("error", gone));
        unfollowed.delete(dir);
      } catch (err) {
        // The list is read all the same; why the folder isn't followed is said once.
        if (!unfollowed.has(dir)) failed(err);
        unfollowed.add(dir);
      }
    }
  };

  /** Where what MoonVane keeps of a template in `checked` is kept by: a worktree's goes by its repository's path. */
  const keptIn = (checked: string) => kitOf(worktreeRepository(worktrees, checked) ?? checked);
  /**
   * The folder a template is in, and the one it is kept by. A project's is read only in a folder main handed out and the
   * user trusts.
   */
  const shelfDir = (at: TemplateRef): Shelf => {
    if (at.shelf === "own") return { dir: library, keys: library };
    const checked = folder(at.folder);
    // The kit's tokens and macros lie beside its templates, and a change to a template must not reach them.
    if (KIT_FILES.includes(at.file)) throw new Error(`There is no template \`${at.file}\``);
    if (!remembersTrust(trusted(), checked, worktreeRepository(worktrees, checked)))
      throw new Error(`MoonVane reads the templates of ${checked} only once you trust its project settings for good.`);
    return { dir: kitOf(checked), keys: keptIn(checked) };
  };

  /** The worktree of MoonVane's that `cwd` is in, where the window names one; null for any other folder. */
  const treeOf = async (cwd: unknown) => {
    if (typeof cwd !== "string" || worktreeOf(worktrees, cwd) === null) return null;
    // Refused unless main handed it out.
    folder(cwd);
    const tree = await treeAt(worktrees, cwd);
    return tree && { cwd, ...tree };
  };
  handle("templates:list", async (cwd) => {
    const [worked, tree] = await Promise.all([projects(), treeOf(cwd)]);
    // A session's first template can come before Claude Code has kept the session, which makes its folder a project.
    const folders = tree && !worked.includes(tree.repository) ? [...worked, tree.repository] : worked;
    hand(folders);
    const shelves = listShelves(library, folders, trusted(), untold(), uses.now());
    const theirs = tree && shelves.projects.find((p) => p.folder === tree.repository);
    if (tree && theirs) {
      const its = projectShelf(tree.cwd, trusted(), untold(), uses.now(), tree.trustedAs);
      shelves.worktree = besideRepository(its, theirs, tree);
      trees.set(tree.cwd, { kit: its.trusted ? kitOf(tree.cwd) : null, git: tree.git });
    }
    for (const dir of trees.keys()) if (!existsSync(dir)) trees.delete(dir);
    const seen = [...trees.values()];
    follow(
      [
        library,
        ...shelves.projects.filter((p) => p.trusted).map((p) => kitOf(p.folder)),
        ...seen.flatMap(({ kit }) => kit ?? []),
      ],
      seen.flatMap(({ git }) => git ?? []),
    );
    return shelves;
  });
  handle("templates:read", (ref) => {
    const at = refOf(ref);
    return readTemplate(shelfDir(at).dir, at.file);
  });

  /** Where a template goes: a project's kit needs no trust to be written to, as Save as template needs none. */
  const shelfFor = (to: ShelfRef): string => (to.shelf === "own" ? library : kitOf(folder(to.folder)));
  /**
   * Carries what MoonVane keeps of `file` on a shelf to the one at `now`, or with null drops it: when you last used it,
   * and your choice of what Claude is told.
   */
  const carry = async ({ dir, keys }: Shelf, file: string, now: string | null) => {
    const was = join(keys, file);
    // It is kept for the repository's own file too, which a change in a worktree leaves there.
    if (keys !== dir && existsSync(was)) return;
    uses.moved(was, now);
    await changeUntold((untold) => untold.flatMap((path) => (path === was ? (now ?? []) : path)));
  };
  /** An answer that changes the template the window names, and has the window list again. */
  const change =
    (make: (shelf: Shelf, file: string, arg: unknown) => unknown) => async (ref: unknown, arg: unknown) => {
      const at = refOf(ref);
      try {
        return await make(shelfDir(at), at.file, arg);
      } finally {
        // Also after one that failed halfway: the window then shows what is there.
        tell();
      }
    };

  handle(
    "templates:rename",
    change(async (shelf, file, name) => {
      const now = renameTemplate(shelf.dir, file, textOf(name, "A template's name"));
      await carry(shelf, file, join(shelf.keys, now));
      return now;
    }),
  );
  handle(
    "templates:describe",
    change(({ dir }, file, when) =>
      describeTemplate(dir, file, when === null ? null : textOf(when, "What a template is for")),
    ),
  );
  handle(
    "templates:duplicate",
    change(({ dir }, file, name) => duplicateTemplate(dir, file, textOf(name, "A template's name"))),
  );
  handle(
    "templates:move",
    change(async (from, file, to) => {
      const shelf = shelfOf(to);
      const there = shelfFor(shelf);
      if (there === from.dir) throw new Error("It is on that shelf already");
      const move = () => moveTemplate(from.dir, file, there);
      const now = shelf.shelf === "own" ? move() : await keepingTrust(folder(shelf.folder), deps, move);
      await carry(from, file, join(there, now));
      return now;
    }),
  );
  handle(
    "templates:delete",
    change(async (shelf, file) => {
      await trash(templatePath(shelf.dir, file));
      await carry(shelf, file, null);
    }),
  );
  handle(
    "templates:tell",
    change(async ({ dir, keys }, file, told) => {
      if (typeof told !== "boolean") throw new Error("Claude is told of a template, or isn't");
      const path = join(keys, basename(templatePath(dir, file)));
      await changeUntold((untold) => [...untold.filter((kept) => kept !== path), ...(told ? [] : [path])]);
    }),
  );
  handle(
    "templates:used",
    change(({ dir, keys }, file) => uses.used(join(keys, basename(templatePath(dir, file))))),
  );

  return {
    close: () => {
      if (gathering) clearTimeout(gathering);
      for (const dir of [...watchers.keys()]) unfollow(dir);
    },
  };
}
