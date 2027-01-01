// The templates' IPC (plan LB3): the window lists the shelves, reads one template and changes one. main.ts gives it
// Electron's side.

import { existsSync, type FSWatcher, watch } from "node:fs";
import { join } from "node:path";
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
import { followTemplate } from "./template-drafts.js";
import type { TemplateUses } from "./template-uses.js";
import { type HeldTrust, keepingTrust, kitOf, listShelves, remembersTrust } from "./templates.js";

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

export function serveTemplates(deps: {
  handle: (channel: string, answer: (...args: unknown[]) => unknown) => void;
  /** The folder of your own templates. */
  library: string;
  /** The folders you worked in, newest first: the projects whose shelves the window lists. */
  projects: () => Promise<string[]>;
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
  /** Your template drafts' folder, and what tells the window that they changed: one may change a template. */
  drafts: { dir: string; changed: () => void };
  /** Tells the window that a shelf's files changed. */
  changed: () => void;
  /** A shelf can't be followed any more. */
  failed: (err: unknown) => void;
}): {
  close: () => void;
  /** The folder a template is in, for a draft that changes it: refused as `templates:read` refuses it. */
  dirOf: (at: TemplateRef) => string;
} {
  const { handle, library, projects, trusted, untold, changeUntold, uses, trash, folder, hand, changed, failed } = deps;
  const { drafts } = deps;
  const watchers = new Map<string, FSWatcher>();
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
  /** Follows the folders the window has a list of, and no others. One that isn't there yet is followed once it lists. */
  const follow = (dirs: readonly string[]) => {
    for (const dir of watchers.keys()) if (!dirs.includes(dir)) unfollow(dir);
    for (const dir of dirs.filter((d) => !watchers.has(d) && existsSync(d))) {
      const heard = () => {
        // A folder that was removed is followed anew when it is back and listed.
        if (!existsSync(dir)) unfollow(dir);
        tell();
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

  /** The folder a template is in. A project's is read only in a folder main handed out and the user trusts. */
  const shelfDir = (at: TemplateRef): string => {
    if (at.shelf === "own") return library;
    const checked = folder(at.folder);
    // The kit's tokens and macros lie beside its templates, and a change to a template must not reach them.
    if (KIT_FILES.includes(at.file)) throw new Error(`There is no template \`${at.file}\``);
    if (!remembersTrust(trusted(), checked))
      throw new Error(`MoonVane reads the templates of ${checked} only once you trust its project settings for good.`);
    return kitOf(checked);
  };

  handle("templates:list", async () => {
    const folders = await projects();
    hand(folders);
    const shelves = listShelves(library, folders, trusted(), untold(), uses.now());
    follow([library, ...shelves.projects.filter((p) => p.trusted).map((p) => kitOf(p.folder))]);
    return shelves;
  });
  handle("templates:read", (ref) => {
    const at = refOf(ref);
    return readTemplate(shelfDir(at), at.file);
  });

  /** Where a template goes: a project's kit needs no trust to be written to, as Save as template needs none. */
  const shelfFor = (to: ShelfRef): string => (to.shelf === "own" ? library : kitOf(folder(to.folder)));
  /**
   * Carries what MoonVane keeps of the file at `was` to the one at `now`, or with null drops it: when you last used it,
   * and your choice of what Claude is told.
   */
  const carry = async (was: string, now: string | null) => {
    uses.moved(was, now);
    await changeUntold((untold) => untold.flatMap((path) => (path === was ? (now ?? []) : path)));
  };
  /**
   * Makes a change of MoonVane's own to the template `file` in `dir`, which gives its file's name in `there` after it, or
   * null for one that is gone, and has the draft that changes that template go on with it as it is then.
   */
  const followed = async <T extends string | null>(
    dir: string,
    file: string,
    make: () => T | Promise<T>,
    there = dir,
  ): Promise<T> => {
    const held = (folderOf: string, name: string) => ({
      path: join(folderOf, name),
      text: readTemplate(folderOf, name),
    });
    const was = held(dir, file);
    const now = await make();
    if (followTemplate(drafts.dir, was, now === null ? null : held(there, now))) drafts.changed();
    return now;
  };
  /** An answer that changes the template the window names, and has the window list again. */
  const change = (make: (dir: string, file: string, arg: unknown) => unknown) => async (ref: unknown, arg: unknown) => {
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
    change(async (dir, file, name) => {
      const now = await followed(dir, file, () => renameTemplate(dir, file, textOf(name, "A template's name")));
      await carry(join(dir, file), join(dir, now));
      return now;
    }),
  );
  handle(
    "templates:describe",
    change(async (dir, file, when) => {
      await followed(dir, file, () => {
        describeTemplate(dir, file, when === null ? null : textOf(when, "What a template is for"));
        return file;
      });
    }),
  );
  handle(
    "templates:duplicate",
    change((dir, file, name) => duplicateTemplate(dir, file, textOf(name, "A template's name"))),
  );
  handle(
    "templates:move",
    change(async (dir, file, to) => {
      const shelf = shelfOf(to);
      const there = shelfFor(shelf);
      if (there === dir) throw new Error("It is on that shelf already");
      const move = () => moveTemplate(dir, file, there);
      const moved = () => (shelf.shelf === "own" ? move() : keepingTrust(folder(shelf.folder), deps, move));
      const now = await followed(dir, file, moved, there);
      await carry(join(dir, file), join(there, now));
      return now;
    }),
  );
  handle(
    "templates:delete",
    change(async (dir, file) => {
      await followed(dir, file, async () => {
        await trash(templatePath(dir, file));
        return null;
      });
      await carry(join(dir, file), null);
    }),
  );
  handle(
    "templates:tell",
    change(async (dir, file, told) => {
      if (typeof told !== "boolean") throw new Error("Claude is told of a template, or isn't");
      const path = templatePath(dir, file);
      await changeUntold((untold) => [...untold.filter((kept) => kept !== path), ...(told ? [] : [path])]);
    }),
  );
  handle(
    "templates:used",
    change((dir, file) => uses.used(templatePath(dir, file))),
  );

  return {
    dirOf: shelfDir,
    close: () => {
      if (gathering) clearTimeout(gathering);
      for (const dir of [...watchers.keys()]) unfollow(dir);
    },
  };
}
