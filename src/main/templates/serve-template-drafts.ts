// The template drafts' IPC (plan LB11): the window lists your drafts, starts one, reads and writes what is drawn in
// one, deletes one, and names and saves one as a template. main-sessions.ts gives it the way a surface is saved.

import { draftPath, dropDraft, listDrafts, readDraft, startDraft, writeDraft } from "./template-drafts.js";

function textOf(value: unknown, what: string): string {
  if (typeof value !== "string") throw new Error(`${what} must be text`);
  return value;
}

const idOf = (value: unknown) => textOf(value, "A draft's id");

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
}): void {
  const { handle, dir, save, trash, changed } = deps;
  let turn: Promise<unknown> = Promise.resolve();
  /**
   * An answer that changes the drafts, and has the window list again: also after one that failed halfway. One at a
   * time, in the order asked, so that nothing is written to a draft between a save's reading it and its removing it.
   */
  const change =
    <T>(make: (...args: unknown[]) => T | Promise<T>) =>
    (...args: unknown[]): Promise<T> => {
      const done = turn.then(() => make(...args)).finally(changed);
      turn = done.catch(() => undefined);
      return done;
    };

  handle("template-drafts:list", () => listDrafts(dir));
  handle("template-drafts:read", (id) => readDraft(dir, idOf(id)));
  handle(
    "template-drafts:start",
    change((asked) => startDraft(dir, textOf(asked, "What a draft is for"))),
  );
  handle(
    "template-drafts:write",
    change((id, dsl) => writeDraft(dir, idOf(id), textOf(dsl, "A surface's source"))),
  );
  handle(
    "template-drafts:delete",
    change((id) => trash(draftPath(dir, idOf(id)))),
  );
  handle(
    "template-drafts:save",
    change(async (id, cwd, as) => {
      const draft = idOf(id);
      const dsl = readDraft(dir, draft);
      if (dsl.trim() === "") throw new Error("Nothing is drawn in this draft yet, so there is no template to save");
      const path = await save(cwd, dsl, as);
      // Only now, with the template written: a save that failed leaves the draft.
      try {
        dropDraft(dir, draft);
      } catch (err) {
        // Said as it is: saving it again would make a second template.
        const why = err instanceof Error ? err.message : String(err);
        throw new Error(`The template is saved, as ${path}, but its draft couldn't be removed: ${why}`);
      }
      return path;
    }),
  );
}
