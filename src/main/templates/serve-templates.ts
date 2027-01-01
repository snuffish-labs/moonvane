// The templates' IPC (plan LB3): the window lists the shelves, reads one template and changes one. main.ts gives it
// Electron's side.

import { existsSync, type FSWatcher, mkdtempSync, rmSync, watch, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  describeTemplate,
  duplicateTemplate,
  KIT_FILES,
  listKit,
  listOwn,
  moveTemplate,
  readTemplate,
  renameTemplate,
  templatePath,
  writeTemplate,
} from "@moonvane/core/surface-kit";
import type { ShelfRef, TemplateRef } from "../../shared/templates.js";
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

function refOf(value: unknown): TemplateRef {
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
  /** Tells the window that a shelf's files changed. */
  changed: () => void;
  /** A shelf can't be followed any more. */
  failed: (err: unknown) => void;
}): { close: () => void } {
  const { handle, library, projects, trusted, untold, changeUntold, uses, trash, folder, hand, changed, failed } = deps;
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
  /** An answer that changes the template the window names, and has the window list again. */
  const change =
    (make: (dir: string, file: string, ...args: unknown[]) => unknown) =>
    async (ref: unknown, ...args: unknown[]) => {
      const at = refOf(ref);
      try {
        return await make(shelfDir(at), at.file, ...args);
      } finally {
        // Also after one that failed halfway: the window then shows what is there.
        tell();
      }
    };

  handle(
    "templates:rename",
    change(async (dir, file, name) => {
      const now = renameTemplate(dir, file, textOf(name, "A template's name"));
      await carry(join(dir, file), join(dir, now));
      return now;
    }),
  );
  handle(
    "templates:describe",
    change((dir, file, when) =>
      describeTemplate(dir, file, when === null ? null : textOf(when, "What a template is for")),
    ),
  );
  /** Puts what a template held in the system's trash, as a file of its name: the way back from a save over it. */
  const keep = (file: string) => async (held: string) => {
    // In the profile, not the system's temp folder, which can be a disk of its own: Linux's trash takes nothing from one.
    const dir = mkdtempSync(join(dirname(library), "template-"));
    try {
      writeFileSync(join(dir, file), held);
      await trash(join(dir, file));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const write = change((dir, file, was, text) => {
    const to = { was: textOf(was, "What the template held"), text: textOf(text, "A template's source") };
    return writeTemplate(dir, file, to, keep(file));
  });
  handle("templates:write", async (ref, was, text) => {
    await write(ref, was, text);
    const at = refOf(ref);
    const { templates } = at.shelf === "own" ? listOwn(library) : listKit(folder(at.folder));
    return templates.find((t) => t.file === at.file)?.problem ?? null;
  });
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
      const now = shelf.shelf === "own" ? move() : await keepingTrust(folder(shelf.folder), deps, move);
      await carry(join(dir, file), join(there, now));
      return now;
    }),
  );
  handle(
    "templates:delete",
    change(async (dir, file) => {
      await trash(templatePath(dir, file));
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
    close: () => {
      if (gathering) clearTimeout(gathering);
      for (const dir of [...watchers.keys()]) unfollow(dir);
    },
  };
}
