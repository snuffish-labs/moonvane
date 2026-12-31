// The templates' IPC (plan LB3): the window lists the shelves and reads one template. main.ts gives it Electron's side.

import { existsSync, type FSWatcher, watch } from "node:fs";
import { readTemplate } from "@moonvane/core/surface-kit";
import type { TemplateRef } from "../../shared/templates.js";
import { kitOf, listShelves, remembersTrust } from "./templates.js";

/** How long changes to a shelf's files are gathered before the window hears of them: a save is several. */
const GATHER_MS = 100;

/** A template the window names, checked where it enters main; its folder is checked when it is used. */
function refOf(value: unknown): TemplateRef {
  const { shelf, folder, file } = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  if (typeof file !== "string") throw new Error("A template is named by its shelf and its file");
  if (shelf === "own") return { shelf, file };
  if (shelf !== "project" || typeof folder !== "string")
    throw new Error("A template is on a project's shelf or your own");
  return { shelf, folder, file };
}

export function serveTemplates(deps: {
  handle: (channel: string, answer: (...args: unknown[]) => unknown) => void;
  /** The folder of your own templates. */
  library: string;
  /** The folders you worked in, newest first: the projects whose shelves the window lists. */
  projects: () => Promise<string[]>;
  /** `trustedFolders` and `untoldTemplates` of the settings, as they are now. */
  trusted: () => Readonly<Record<string, string>>;
  untold: () => readonly string[];
  /** A folder the window names, refused unless main handed it out. */
  folder: (cwd: unknown) => string;
  hand: (folders: readonly string[]) => void;
  /** Tells the window that a shelf's files changed. */
  changed: () => void;
  /** A shelf can't be followed any more. */
  failed: (err: unknown) => void;
}): { close: () => void } {
  const { handle, library, projects, trusted, untold, folder, hand, changed, failed } = deps;
  const watchers = new Map<string, FSWatcher>();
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
      watchers.set(dir, watch(dir, heard).on("error", gone));
    }
  };

  /** The folder a template is in. A project's is read only in a folder main handed out and the user trusts. */
  const shelfDir = (at: TemplateRef): string => {
    if (at.shelf === "own") return library;
    const checked = folder(at.folder);
    if (!remembersTrust(trusted(), checked))
      throw new Error(`MoonVane reads the templates of ${checked} only once you trust its project settings for good.`);
    return kitOf(checked);
  };

  handle("templates:list", async () => {
    const folders = await projects();
    hand(folders);
    const shelves = listShelves(library, folders, trusted(), untold());
    follow([library, ...shelves.projects.filter((p) => p.trusted).map((p) => kitOf(p.folder))]);
    return shelves;
  });
  handle("templates:read", (ref) => {
    const at = refOf(ref);
    return readTemplate(shelfDir(at), at.file);
  });

  return {
    close: () => {
      if (gathering) clearTimeout(gathering);
      for (const dir of [...watchers.keys()]) unfollow(dir);
    },
  };
}
