// The template drafts' IPC (plan LB11): the window lists your drafts, starts one, also to change a template (plan LB7),
// reads and writes what is drawn in one, deletes one, saves one, as a new template or in place of the one it changes,
// and asks for the session that makes one. main-sessions.ts gives it the way a surface is saved and a session started,
// and hands it what such a session says of its draft.

import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import {
  KIT_DIR,
  macrosText,
  readTemplate,
  templateProblem,
  withoutMacros,
  writeTemplate,
} from "@moonvane/core/surface-kit";
import type { DraftDrawn, TemplateDraft, TemplateRef } from "../../shared/templates.js";
import { refOf } from "./serve-templates.js";
import {
  askFirst,
  beginTalk,
  draftOfTemplate,
  draftPath,
  dropBlank,
  dropDraft,
  keepDrawn,
  listDrafts,
  readDraft,
  startDraft,
  type Talk,
  writeDraft,
} from "./template-drafts.js";
import { remembersTrust } from "./templates.js";

function textOf(value: unknown, what: string): string {
  if (typeof value !== "string") throw new Error(`${what} must be text`);
  return value;
}

const idOf = (value: unknown) => textOf(value, "A draft's id");

const said = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Where the template at `path` is, in the window's words: on your own shelf, the folder `library`, or a project's. */
function refAt(library: string, path: string): TemplateRef {
  const [shelf, file] = [dirname(path), basename(path)];
  return shelf === library
    ? { shelf: "own", file }
    : { shelf: "project", folder: resolve(shelf, relative(KIT_DIR, "")), file };
}

/**
 * The source `dsl` of a draft for its session in `cwd`, which reads it with the macros of that folder alone: a change to
 * the template at `of`, of another project, has its macros turned into primitives. Your own templates are in `library`,
 * and only a project in `trusted` is read: the session says what it doesn't know of any other's.
 */
export function sourceIn(
  library: string,
  trusted: Readonly<Record<string, string>>,
  cwd: string,
  dsl: string,
  of: string | null,
): string {
  const at = of === null ? null : refAt(library, of);
  if (at?.shelf !== "project" || at.folder === cwd || !remembersTrust(trusted, at.folder)) return dsl;
  return withoutMacros(at.folder, dsl);
}

export function serveTemplateDrafts(deps: {
  handle: (channel: string, answer: (...args: unknown[]) => unknown) => void;
  /** The folder of your drafts, in the profile. */
  dir: string;
  /** Saves a surface's source as a new template, as Save as template does, and resolves with its path. */
  save: (cwd: unknown, dsl: string, as: unknown) => Promise<string>;
  /** Moves a file to the system's trash, where the user can get it back. */
  trash: (path: string) => Promise<void>;
  /** Tells the window that the drafts changed. */
  changed: () => void;
  /**
   * The session that makes the draft `id`, by its id: the open one, else one that goes on with `talk`, else a new one
   * in `cwd`, which is the window's word for a folder, that begins with the message `begin` gives for the folder it is
   * in, or with none for null.
   */
  talk: (id: string, begin: (folder: string) => string | null, talk: Talk | null, cwd: unknown) => Promise<string>;
  /** The shelves, for a draft that changes a template. */
  shelves: {
    /** The folder of your own templates, in the profile. */
    library: string;
    /** The folder a template is in. Throws for a project's that isn't read, as for any other use of it. */
    dirOf: (at: TemplateRef) => string;
    /** Main knows the folder of a draft's template: the window named it, checked, when the draft was made. */
    hand: (folders: readonly string[]) => void;
    /** Tells the window that a shelf's files changed. */
    changed: () => void;
  };
  /** The source of a draft, which changes the template at the path `of` or none, as its session in `cwd` can read it. */
  sourceFor: (cwd: string, dsl: string, of: string | null) => string;
  /** The draft `id` was saved or deleted: its session makes none any more. */
  gone: (id: string) => void;
  /** You changed the source of the draft `id`: an open session that makes it goes on from that. */
  edited: (id: string) => void;
}): {
  /**
   * Keeps what a session says of the draft it makes, in turn with the window's changes: what it drew, or the data to
   * try it with, or where its talk is, or what you said there, which a blank draft has as what you ask for. The
   * session is in `cwd`. A drawing that can't be kept is said on the draft until one is.
   */
  keep: (
    id: string,
    part: Pick<DraftDrawn, "dsl"> | Pick<DraftDrawn, "shown" | "others"> | { talk: Talk } | { asked: string },
    cwd: string,
  ) => Promise<void>;
  /** No session makes the draft `id` any more, or none could begin: a blank one goes with it. */
  left: (id: string) => Promise<void>;
} {
  const { handle, dir, save, trash, changed, talk, sourceFor, edited, shelves } = deps;
  /** Why what Claude drew last in a draft couldn't be kept, by the draft's id. */
  const unkept = new Map<string, string>();
  const gone = (id: string) => {
    unkept.delete(id);
    deps.gone(id);
  };
  let turn: Promise<unknown> = Promise.resolve();
  /**
   * Changes the drafts, and has the window list again: also after a change that failed halfway. One at a time, in the
   * order asked, so that nothing is written to a draft between a save's reading it and its removing it.
   */
  const inTurn = <T>(make: () => T | Promise<T>): Promise<T> => {
    const done = turn.then(make).finally(changed);
    turn = done.catch(() => undefined);
    return done;
  };
  const change =
    <T>(make: (...args: unknown[]) => T | Promise<T>) =>
    (...args: unknown[]): Promise<T> =>
      inTurn(() => make(...args));

  const sentTo = (cwd: string) => (dsl: string, of: string | null) => sourceFor(cwd, dsl, of);
  /** The project whose macros the template `at` may use; null for one of your own. Throws for a shelf that isn't read. */
  const kitFor = (at: TemplateRef): string | null => {
    if (at.shelf === "project") shelves.hand([at.folder]);
    shelves.dirOf(at);
    return at.shelf === "project" ? at.folder : null;
  };
  /** The text of the macros the template `at` may use; null without any. */
  const macrosOf = (at: TemplateRef): string | null => {
    let kit: string | null;
    try {
      kit = kitFor(at);
    } catch {
      // A shelf that isn't read gives none: the list says why on the draft.
      return null;
    }
    return kit && macrosText(kit);
  };
  /** A draft is checked as what it is saved as: a change to a project's template with the macros of its kit. */
  const look = (path: string | null, dsl: string) => {
    const at = path === null ? null : refAt(shelves.library, path);
    const of = { of: at, macros: at && macrosOf(at) };
    if (dsl.trim() === "") return { ...of, problem: null };
    try {
      return { ...of, problem: templateProblem(at && kitFor(at), dsl) };
    } catch (err) {
      return { ...of, problem: { message: said(err), line: null, col: null } };
    }
  };
  /** Removes a draft that was saved, `as` the error says when that fails: saving again would do it all twice. */
  const saved = (draft: string, as: string) => {
    try {
      dropDraft(dir, draft);
    } catch (err) {
      throw new Error(`The template is saved${as}, but its draft couldn't be removed: ${said(err)}`);
    }
    gone(draft);
  };
  /** Puts what a template held in the system's trash, as a file of its name: the way back from a save over it. */
  const keepHeld = (file: string) => async (held: string) => {
    // In the profile, not the system's temp folder, which can be a disk of its own: Linux's trash takes nothing from one.
    const aside = mkdtempSync(join(dirname(shelves.library), "template-"));
    try {
      writeFileSync(join(aside, file), held);
      await trash(join(aside, file));
    } finally {
      rmSync(aside, { recursive: true, force: true });
    }
  };

  handle("template-drafts:list", () =>
    listDrafts(dir, look).map((draft): TemplateDraft => ({ ...draft, unkept: unkept.get(draft.id) ?? null })),
  );
  handle("template-drafts:read", (id) => {
    const { dsl, shown, others, mine } = readDraft(dir, idOf(id));
    return { dsl, shown, others, mine };
  });
  handle("template-drafts:talk", (id, cwd, asks) => {
    const draft = idOf(id);
    const words = asks === undefined ? null : textOf(asks, "What Claude should change");
    const begin = (folder: string) => beginTalk(dir, draft, words, sentTo(folder));
    return talk(draft, begin, readDraft(dir, draft).talk, cwd);
  });
  handle(
    "template-drafts:start",
    change((asked) => startDraft(dir, textOf(asked, "What a draft is for"))),
  );
  handle(
    "template-drafts:edit",
    change((ref) => {
      const at = refOf(ref);
      const shelf = shelves.dirOf(at);
      return draftOfTemplate(dir, join(shelf, at.file), readTemplate(shelf, at.file));
    }),
  );
  handle(
    "template-drafts:write",
    change((id, dsl) => {
      const draft = idOf(id);
      writeDraft(dir, draft, { dsl: textOf(dsl, "A surface's source"), mine: true });
      edited(draft);
    }),
  );
  handle(
    "template-drafts:delete",
    change(async (id) => {
      const draft = idOf(id);
      await trash(draftPath(dir, draft));
      gone(draft);
    }),
  );
  handle(
    "template-drafts:save",
    change(async (id, cwd, as) => {
      const draft = idOf(id);
      const { dsl } = readDraft(dir, draft);
      if (dsl.trim() === "") throw new Error("Nothing is drawn in this draft yet, so there is no template to save");
      const path = await save(cwd, dsl, as);
      // Only now, with the template written: a save that failed leaves the draft.
      saved(draft, `, as ${path}`);
      return path;
    }),
  );
  handle(
    "template-drafts:save-over",
    change(async (id, over) => {
      const draft = idOf(id);
      const expected = over === undefined ? undefined : textOf(over, "What the file holds now");
      const { dsl, of } = readDraft(dir, draft);
      if (of === null) throw new Error("This draft changes no template, so it is saved with a name and a shelf");
      const at = refAt(shelves.library, of.path);
      const problem = templateProblem(kitFor(at), dsl);
      if (problem) {
        const where = problem.line === null ? "" : `Line ${problem.line}, column ${problem.col}: `;
        throw new Error(`The template stays as it is until this is right. ${where}${problem.message}`);
      }
      const now = await writeTemplate(
        dirname(of.path),
        at.file,
        { was: expected ?? of.was, text: dsl },
        keepHeld(at.file),
      );
      if (now !== null) return now;
      shelves.changed();
      saved(draft, "");
      return null;
    }),
  );
  return {
    keep: (id, part, cwd) =>
      inTurn(() => {
        if ("dsl" in part) {
          try {
            keepDrawn(dir, id, part.dsl, sentTo(cwd));
          } catch (err) {
            unkept.set(id, said(err));
            throw err;
          }
          unkept.delete(id);
          return;
        }
        return "asked" in part ? askFirst(dir, id, part.asked) : writeDraft(dir, id, part);
      }),
    left: (id) => inTurn(() => dropBlank(dir, id)),
  };
}
