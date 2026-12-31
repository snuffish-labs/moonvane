import type { ShelfRef, TemplateRef } from "../../shared/templates.js";

/** A shelf the Library shows alone: every template, one project's by its folder, or your own. */
export type ShelfTab = "all" | "own" | `project ${string}`;

/** Where you are in the Library: the shelf, what you search for, and the template picked last, by its key. */
export type LibraryAt = { shelf: ShelfTab; query: string; picked: string | null };
export const LIBRARY_START: LibraryAt = { shelf: "all", query: "", picked: null };

/** A shelf's tab. */
export const shelfTab = (at: ShelfRef): ShelfTab => (at.shelf === "own" ? "own" : `project ${at.folder}`);

/** A template's key: go to `{ view: "library", shelf: "all", query: "", picked: templateKey(at) }` to show it. */
export const templateKey = (at: TemplateRef) => `${shelfTab(at)}/${at.file}`;
