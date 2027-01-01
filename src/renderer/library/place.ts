import type { ShelfRef, TemplateRef } from "../../shared/templates.js";

/** What a kit has beside its templates, each kind under a tab of its own. */
export type KitTab = "macros" | "tokens";

/**
 * A shelf the Library shows alone: every template, one project's by its folder, your own, the templates you are still
 * making, or the kits' macros or tokens.
 */
export type ShelfTab = "all" | "drafts" | "own" | `project ${string}` | KitTab;

/**
 * What you make in place of the shelves: a template you have said nothing of yet, or a draft by its id. `back` is where
 * you were when you began to change a template, which is where leaving goes.
 */
export type Making = { draft: string | null; back?: Pick<LibraryAt, "shelf" | "query" | "picked"> };

/**
 * Where you are in the Library: the shelf, what you search for, the template picked last, by its key, or the draft, by
 * its id, and what you are making there, null on the shelves.
 */
export type LibraryAt = { shelf: ShelfTab; query: string; picked: string | null; making: Making | null };
export const LIBRARY_START: LibraryAt = { shelf: "all", query: "", picked: null, making: null };

/** The Library's shelves, all of them, whatever you had open or searched for there. */
export const THE_SHELVES = { view: "library", shelf: "all", query: "", making: null } as const;
/** The Library's view for making a template, on a draft by its id, or on a new one. */
export const makeIn = (draft: string | null) =>
  ({ view: "library", shelf: "drafts", query: "", making: { draft } }) as const;

/** The Library's Drafts shelf, at a draft by its id. */
export const draftIn = (picked: string) =>
  ({ view: "library", shelf: "drafts", query: "", making: null, picked }) as const;

/** The Library's view for making a template, on the draft that changes the one at `at`. */
export const editIn = (draft: string, at: TemplateRef) => {
  const back = { shelf: "all", query: "", picked: templateKey(at) } as const;
  return { view: "library", ...back, shelf: "drafts", making: { draft, back } } as const;
};

/** A shelf's tab. */
export const shelfTab = (at: ShelfRef): ShelfTab => (at.shelf === "own" ? "own" : `project ${at.folder}`);

/** A template's key: go to `{ view: "library", shelf: "all", query: "", picked: templateKey(at) }` to show it. */
export const templateKey = (at: TemplateRef) => `${shelfTab(at)}/${at.file}`;
