// The surface templates on your shelves (plan LB3), as main lists them for the window. No Node or Electron import.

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
  tokens: { name: string; value: string }[];
  /** What is wrong with the folder, `tokens.kdl` or `macros.kdl`. */
  problems: string[];
};

export type Shelves = {
  /** Your own templates, which every session is told of. */
  own: Template[];
  /** Why your own shelf can't be read; null when it can. */
  ownProblem: string | null;
  /** The shelf of each project you worked in, newest first. */
  projects: ProjectShelf[];
};
