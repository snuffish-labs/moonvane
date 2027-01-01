// The surface templates on your shelves (plan LB3), as main lists them for the window. No Node or Electron import.

import type { TemplateExample } from "@moonvane/core/protocol";

/** A shelf: a project's kit, by a folder main listed or handed out, or your own. */
export type ShelfRef = { shelf: "project"; folder: string } | { shelf: "own" };

/** One template: its shelf, and its file's name there. */
export type TemplateRef = ShelfRef & { file: string };

/** How a surface is saved as a template: under a name, with what it is for or null, on a shelf. */
export type SaveAs = { name: string; when: string | null; shelf: "project" | "own" };

export type Template = {
  file: string;
  /** What its file calls it, else its surface's title, else its file's name. */
  name: string;
  /** What its file says it is for; null when it doesn't. */
  when: string | null;
  /** Whether a new session's prompt lists it: your own choice, on until you turn it off. */
  told: boolean;
  /** When the file last changed, in ms. */
  changed: number;
  /** When you last used it to start a surface or a session, in ms; null for never. */
  used: number | null;
  /** Why no surface can start from it, with where in the file when the DSL says; null for one that is fine. */
  problem: { message: string; line: number | null; col: number | null } | null;
};

/** A project's shelf: the kit in `.moonvane/surfaces/` of its folder. */
export type ProjectShelf = {
  folder: string;
  /**
   * Whether the folder's project settings, as they are now, are ones you had MoonVane remember. Nothing is read from
   * a kit without that, so the rest is empty then.
   */
  trusted: boolean;
  templates: Template[];
  /** The kit's macros and tokens, to show, not to change. */
  macros: { name: string; params: string[] }[];
  /** The text of the kit's `macros.kdl` while it has no error, with which the window draws what uses them. */
  macrosSource?: string;
  tokens: { name: string; value: string }[];
  /** What is wrong with the folder, `tokens.kdl` or `macros.kdl`. */
  problems: string[];
};

/**
 * The shelf of a worktree MoonVane made, for a session there. It is read by the worktree's own trust, which you gave for
 * its repository, and lists everything the worktree has.
 */
export type WorktreeShelf = ProjectShelf & {
  /** The same folder in the checkout the worktree was made from, whose shelf is among the projects'. */
  repository: string;
  /** That checkout, which the window names the session by. */
  checkout: string;
  /** The branch checked out in the worktree; null on none. */
  branch: string | null;
  /** The files of the templates that the repository's folder has the same. */
  shared: string[];
  /** The files the branch left as they were, and that the repository's folder has otherwise now, or deleted. */
  behind: string[];
};

export type Shelves = {
  /** Your own templates, which every session is told of. */
  own: Template[];
  /** Why your own shelf can't be read; null when it can. */
  ownProblem: string | null;
  /** The shelf of each project you worked in, newest first. */
  projects: ProjectShelf[];
  /** There is a template draft, or the drafts can't be read, which the Library says; absent while there is none. */
  hasDrafts?: true;
  /** The shelf of the worktree the list was asked for; absent for any other folder, and where none was named. */
  worktree?: WorktreeShelf;
};

/**
 * A template draft (plan LB11): a template that is still being made. It is kept in the profile from the first
 * sentence, with no name and no shelf, and is no template until it is named and saved: no session is told of it and
 * nothing starts from it.
 */
export type TemplateDraft = {
  /** What main names it by. */
  id: string;
  /** What you first said you wanted, in your words; empty for a change to a template that no talk began on yet. */
  asked: string;
  /** The folder its talk with Claude is in; null before it has one. */
  folder: string | null;
  /** The template it changes, and is saved in place of; null for a draft of a new one. */
  of: TemplateRef | null;
  /** It changes a template and holds just what that had: nothing was changed or asked in it yet. */
  untouched: boolean;
  /**
   * The title of the surface drawn so far, or what the template it changes is called; null with nothing drawn, or with a
   * drawing that can't be read.
   */
  title: string | null;
  /** Whether anything is drawn yet. */
  drawn: boolean;
  /** When it last changed, in ms. */
  changed: number;
  /**
   * Why what is drawn can't be shown or saved as it is, with where in its source when the DSL says, or why the draft's
   * file can't be read; null for one that is fine, and for one with nothing drawn.
   */
  problem: Template["problem"];
  /** Why what Claude drew last couldn't be kept in it, so that only its session has that; null when it was. */
  unkept: string | null;
  /**
   * The text of its kit's `macros.kdl`, which a change to a project's template may use. Null for any other draft,
   * without macros, and for a kit that isn't read.
   */
  macros: string | null;
};

/**
 * What is drawn in a template draft: the source of the surface so far, empty before the first one, and the data
 * Claude named to try it with, three sets at most. The first is the data it was drawn with, which its source holds:
 * `shown` is Claude's name for that, null before it named any. `others` are the sets beside it. `mine` says that you
 * wrote the source yourself since Claude last drew.
 */
export type DraftDrawn = { dsl: string; shown: string | null; others: TemplateExample[]; mine: boolean };
