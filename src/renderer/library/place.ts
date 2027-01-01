import type { ShelfRef, TemplateRef } from "../../shared/templates.js";

/** What a kit has beside its templates, each kind under a tab of its own. */
export type KitTab = "macros" | "tokens";

/** A shelf the Library shows alone: every template, one project's by its folder, your own, or the kits' macros or tokens. */
export type ShelfTab = "all" | "own" | `project ${string}` | KitTab;

/** Where you are in the Library: the shelf, what you search for, and the template picked last, by its key. */
export type LibraryAt = { shelf: ShelfTab; query: string; picked: string | null };
export const LIBRARY_START: LibraryAt = { shelf: "all", query: "", picked: null };

/** A shelf's tab. */
export const shelfTab = (at: ShelfRef): ShelfTab => (at.shelf === "own" ? "own" : `project ${at.folder}`);

/** A template's key: go to `{ view: "library", shelf: "all", query: "", picked: templateKey(at) }` to show it. */
export const templateKey = (at: TemplateRef) => `${shelfTab(at)}/${at.file}`;

/**
 * A template whose source is being edited. `source` is null until its file is read: then what the file held, and the
 * text as it is written now. The window keeps it while you are elsewhere, so going away loses nothing.
 */
export type TemplateEdit = { at: TemplateRef; name: string; source: { was: string; text: string } | null };
