// The template drafts' IPC (plan LB11): the window lists your drafts, starts one, reads and writes what is drawn in
// one, deletes one, names and saves one as a template, and asks for the session that makes one. main-sessions.ts gives
// it the way a surface is saved and a session started, and hands it what such a session says of its draft.

import type { DraftDrawn } from "../../shared/templates.js";
import {
  draftPath,
  drawDraft,
  dropDraft,
  listDrafts,
  readDraft,
  startDraft,
  type Talk,
  writeDraft,
} from "./template-drafts.js";

/** What a draft's session drew: the surface's source, and the data it shows. */
type Drew = { dsl: string; data: DraftDrawn["examples"][number]["data"] };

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
  /**
   * The session that makes the draft `id`, by its id: the open one, else one that goes on with `talk`, else a new one
   * in `cwd`, which is the window's word for a folder, that begins with `asked`.
   */
  talk: (id: string, asked: string, talk: Talk | null, cwd: unknown) => Promise<string>;
  /** The draft `id` was saved or deleted: its session makes none any more. */
  gone: (id: string) => void;
}): {
  /**
   * Keeps what a session says of the draft it makes, in turn with the window's changes: what it drew, with the data
   * that shows, or the data to try it with, or where its talk is.
   */
  keep: (id: string, said: Drew | Pick<DraftDrawn, "examples"> | { talk: Talk }) => Promise<void>;
} {
  const { handle, dir, save, trash, changed, talk, gone } = deps;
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

  handle("template-drafts:list", () => listDrafts(dir));
  handle("template-drafts:read", (id) => {
    const { dsl, examples } = readDraft(dir, idOf(id));
    return { dsl, examples };
  });
  handle("template-drafts:talk", (id, cwd) => {
    const draft = idOf(id);
    const kept = readDraft(dir, draft);
    return talk(draft, kept.asked, kept.talk, cwd);
  });
  handle(
    "template-drafts:start",
    change((asked) => startDraft(dir, textOf(asked, "What a draft is for"))),
  );
  handle(
    "template-drafts:write",
    change((id, dsl) => writeDraft(dir, idOf(id), { dsl: textOf(dsl, "A surface's source") })),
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
      try {
        dropDraft(dir, draft);
      } catch (err) {
        // Said as it is: saving it again would make a second template.
        const why = err instanceof Error ? err.message : String(err);
        throw new Error(`The template is saved, as ${path}, but its draft couldn't be removed: ${why}`);
      }
      gone(draft);
      return path;
    }),
  );
  return {
    keep: (id, said) =>
      inTurn(() => ("data" in said ? drawDraft(dir, id, said.dsl, said.data) : writeDraft(dir, id, said))),
  };
}
