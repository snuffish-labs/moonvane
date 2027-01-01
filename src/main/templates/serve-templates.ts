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
  withoutMacros,
} from "@moonvane/core/surface-kit";
import type { ProjectShelf, ShelfRef, Shelves, TemplateRef } from "../../shared/templates.js";
import { worktreeRepository } from "../coordinator/worktrees.js";
import { onDisk } from "../sessions/repository.js";
import { allKeptBy, keptBy } from "./kept-by.js";
import { followTemplate, hasDrafts } from "./template-drafts.js";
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

/** A template the window names, checked as a shelf is. */
export function refOf(value: unknown): TemplateRef {
  const { file } = fieldsOf(value);
  if (typeof file !== "string") throw new Error("A template is named by its shelf and its file");
  return { ...shelfOf(value), file };
}

function textOf(value: unknown, what: string): string {
  if (typeof value !== "string") throw new Error(`${what} must be text`);
  return value;
}

/**
 * The folder of a shelf, and the folder its templates are kept by in `untoldTemplates` and the record of uses. For a
 * worktree's shelf that is its repository's.
 */
type Shelf = { dir: string; keys: string; inWorktree: boolean };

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
  /** When each template was last used, kept by its file's real path. */
  uses: Pick<TemplateUses, "now" | "used" | "moved">;
  /** Moves a file to the system's trash, where the user can get it back. */
  trash: (path: string) => Promise<void>;
  /** Your template drafts' folder, and what tells the window that they changed: one may change a template. */
  drafts: { dir: string; changed: () => void };
  /** Tells the window that a shelf's files changed. */
  changed: () => void;
  /** A shelf can't be followed any more. */
  failed: (err: unknown) => void;
}): {
  close: () => void;
  /** The folder a template is in, for a draft that changes it: refused as any other change to it is. */
  dirOf: (at: TemplateRef) => string;
  /** A draft was started, changed or removed: the window lists again when that made the first one or took the last. */
  draftsChanged: () => void;
} {
  const { handle, library, projects, worktrees, trusted, untold, uses, trash, folder, hand } = deps;
  const { changed, failed } = deps;
  const watchers = new Map<string, FSWatcher>();
  /** The worktrees the window asked for, until they are gone: each one's shelf and its repository's, and where git keeps its `HEAD`. */
  const trees = new Map<string, { kits: string[]; git: string | null }>();
  /** Whether there was a draft at the last list. */
  let listedDrafts = false;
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
      // A change to a project's template is drawn and checked with the macros of its kit.
      deps.drafts.changed();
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

  const own: Shelf = { dir: library, keys: library, inWorktree: false };
  /** The shelf of the project in `checked`, a folder main handed out. */
  const kitIn = (checked: string): Shelf => {
    const of = worktreeRepository(worktrees, checked);
    return { dir: kitOf(checked), keys: kitOf(of ?? checked), inWorktree: of !== null };
  };
  /** Changes which templates Claude isn't told of: `change` gets and gives their real paths, each once. */
  const changeUntold = (change: (now: string[]) => string[]) =>
    deps.changeUntold((now) => allKeptBy(change(allKeptBy(now))));
  /**
   * The folder a template is in, and the one it is kept by. A project's is read only in a folder main handed out and the
   * user trusts.
   */
  const shelfDir = (at: TemplateRef): Shelf => {
    if (at.shelf === "own") return own;
    const checked = folder(at.folder);
    // The kit's tokens and macros lie beside its templates, and a change to a template must not reach them.
    if (KIT_FILES.includes(at.file)) throw new Error(`There is no template \`${at.file}\``);
    if (!remembersTrust(trusted(), checked, worktreeRepository(worktrees, checked)))
      throw new Error(`MoonVane reads the templates of ${checked} only once you trust its project settings for good.`);
    return kitIn(checked);
  };

  /** The worktree of MoonVane's that `cwd` is in, where the window names one; null for any other folder. */
  const treeOf = (cwd: unknown) => {
    const tree = typeof cwd === "string" ? treeAt(worktrees, cwd) : null;
    // Refused unless main handed it out.
    return tree && { cwd: folder(cwd), ...tree };
  };
  /** Follows your own shelf, those of `listed` that are read, and the worktrees' that are still there. */
  const followListed = (listed: readonly ProjectShelf[]) => {
    for (const dir of trees.keys()) if (!existsSync(dir)) trees.delete(dir);
    const seen = [...trees.values()];
    const read = listed.filter((p) => p.trusted).map((p) => kitOf(p.folder));
    follow(
      [library, ...read, ...seen.flatMap(({ kits }) => kits)],
      seen.flatMap(({ git }) => git ?? []),
    );
  };
  handle("templates:list", async (cwd) => {
    const worked = await projects();
    const tree = treeOf(cwd);
    // A session's first template can come before Claude Code has kept the session, which makes its folder a project.
    // A worktree knows its repository by its real path, and you may have opened and trusted it by a link's.
    const isRepository = (at: string) => tree !== null && onDisk(at) === tree.repository;
    const folders = tree && !worked.some(isRepository) ? [...worked, tree.repository] : worked;
    hand(folders);
    listedDrafts = hasDrafts(deps.drafts.dir);
    const shelves: Shelves = {
      ...listShelves(library, folders, trusted(), untold(), uses.now()),
      ...(listedDrafts && { hasDrafts: true }),
    };
    const repositorys = shelves.projects.filter((p) => isRepository(p.folder));
    const theirs = repositorys.find((p) => p.trusted) ?? repositorys[0];
    const its = tree && projectShelf(tree.cwd, trusted(), untold(), uses.now(), tree.trustedAs);
    if (tree && its && theirs) {
      const read = [its, theirs].filter((p) => p.trusted);
      trees.set(tree.cwd, { kits: read.map((p) => kitOf(p.folder)), git: tree.git });
    }
    followListed(shelves.projects);
    // Once the folders are followed: git takes a while, and a change meanwhile has to be heard.
    if (tree && its && theirs) shelves.worktree = await besideRepository(its, theirs, tree);
    return shelves;
  });
  handle("templates:read", (ref, alone) => {
    const at = refOf(ref);
    const text = readTemplate(shelfDir(at).dir, at.file);
    return alone === true && at.shelf === "project" ? withoutMacros(folder(at.folder), text) : text;
  });

  /** Where a template goes: a project's kit needs no trust to be written to, as Save as template needs none. */
  const shelfFor = (to: ShelfRef): Shelf => (to.shelf === "own" ? own : kitIn(folder(to.folder)));
  /** The folder of a shelf whose templates the Library changes, which a worktree's aren't: it lists none of them. */
  const inLibrary = ({ dir, inWorktree }: Shelf): string => {
    if (inWorktree)
      throw new Error("A template in a worktree can be changed here once its repository's folder has it.");
    return dir;
  };
  /**
   * Carries what MoonVane keeps of `file` on a shelf to the one at `now`, or with null drops it: when you last used it,
   * and your choice of what Claude is told.
   */
  const carry = async ({ dir, inWorktree }: Shelf, file: string, now: string | null) => {
    // It is kept for the repository's own file too, and for its other worktrees'.
    if (inWorktree) return;
    const was = keptBy(join(dir, file));
    uses.moved(was, now);
    await changeUntold((untold) => untold.flatMap((path) => (path === was ? (now ?? []) : path)));
  };
  const held = (dir: string, file: string) => ({ path: join(dir, file), text: readTemplate(dir, file) });
  /** Has the draft that changes the template that was `was` go on with it in `file` in `dir`, where MoonVane put it. */
  const bringDraft = (was: ReturnType<typeof held>, dir: string, file: string) => {
    try {
      if (followTemplate(deps.drafts.dir, was, held(dir, file))) deps.drafts.changed();
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      throw new Error(`The template is changed, but the draft of a change to it couldn't go on with it: ${why}`);
    }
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
      const was = held(inLibrary(shelf), file);
      const now = renameTemplate(shelf.dir, file, textOf(name, "A template's name"));
      await carry(shelf, file, join(shelf.dir, now));
      bringDraft(was, shelf.dir, now);
      return now;
    }),
  );
  handle(
    "templates:describe",
    change((shelf, file, when) => {
      const was = held(inLibrary(shelf), file);
      describeTemplate(shelf.dir, file, when === null ? null : textOf(when, "What a template is for"));
      bringDraft(was, shelf.dir, file);
    }),
  );
  handle(
    "templates:duplicate",
    change((shelf, file, name) => duplicateTemplate(inLibrary(shelf), file, textOf(name, "A template's name"))),
  );
  handle(
    "templates:move",
    change(async (from, file, to) => {
      const shelf = shelfOf(to);
      const there = inLibrary(shelfFor(shelf));
      if (there === from.dir) throw new Error("It is on that shelf already");
      const was = held(inLibrary(from), file);
      const move = () => moveTemplate(from.dir, file, there);
      const now = shelf.shelf === "own" ? move() : await keepingTrust(folder(shelf.folder), deps, move);
      await carry(from, file, join(there, now));
      bringDraft(was, there, now);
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
      const path = keptBy(join(keys, basename(templatePath(dir, file))));
      await changeUntold((untold) => [...untold.filter((kept) => kept !== path), ...(told ? [] : [path])]);
    }),
  );
  handle(
    "templates:used",
    change(({ dir, keys }, file) => uses.used(join(keys, basename(templatePath(dir, file))))),
  );

  return {
    dirOf: (at) => inLibrary(shelfDir(at)),
    draftsChanged: () => {
      if (hasDrafts(deps.drafts.dir) !== listedDrafts) tell();
    },
    close: () => {
      if (gathering) clearTimeout(gathering);
      for (const dir of [...watchers.keys()]) unfollow(dir);
    },
  };
}
