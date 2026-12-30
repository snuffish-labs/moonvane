import type { Hunk } from "@moonvane/core";
import { type KeyboardEvent, type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { SessionDiff } from "../../shared/ipc.js";
import { isKey } from "../bound-keys.js";
import { cursorAt, putCursor } from "../code/code-field.js";
import { typing } from "../keys.js";
import { rowAt } from "./Diffs.js";
import { type Caret, type Editing, linesToEdit } from "./edit-lines.js";
import { linesToAsk, selectedLines } from "./range.js";
import type { ShownFile } from "./unchanged.js";
import { whoseOf } from "./whose.js";

/**
 * Changing lines yourself in a session's review (LD14): one place at a time. `at` is where, and it stays while they are
 * saved, until `files` is the diff that has them.
 */
export function useEditing(p: {
  sessionId: string;
  files: SessionDiff[];
  pane: RefObject<HTMLElement | null>;
  /** Writes your lines; none where they can't be changed. */
  edit: ((sessionId: string, path: string, hunk: Hunk) => Promise<void>) | undefined;
  /** Reads the diff again: with the lines as saved, or as they are on disk when they couldn't be. */
  onRead: () => void;
  refocus: () => void;
  mac: boolean;
}) {
  const { sessionId, files, pane, edit, onRead, refocus, mac } = p;
  const [at, setAt] = useState<Editing | null>(null);
  const saved = useRef<{ files: SessionDiff[]; caret: Caret } | null>(null);
  /** The field was told that the file isn't what the diff shows. */
  const refused = useRef(false);
  /** Where the cursor goes once the lines are drawn again. */
  const back = useRef<{ path: string; caret: Caret } | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another session's files are other files.
  useLayoutEffect(() => setAt(null), [sessionId]);
  // Before the new diff shows, or the field would stand over other lines for a moment.
  useLayoutEffect(() => {
    if (!at || !saved.current || saved.current.files === files) return;
    back.current = { path: at.path, caret: saved.current.caret };
    saved.current = null;
    setAt(null);
  }, [files, at]);
  useLayoutEffect(() => {
    if (at || !back.current) return;
    const { path, caret } = back.current;
    back.current = null;
    const row = rowAt(pane.current, { path, line: caret.line, removed: false });
    if (!row || !putCursor(row, caret.column)) refocus();
  });
  /** The lines being changed in `file`, null for none; undefined where its lines aren't yours to change. */
  const editsOf = (file: SessionDiff & ShownFile): Editing | null | undefined => {
    if (!edit || file.unchanged || whoseOf(file) === "others") return undefined;
    return file.path === at?.path ? at : null;
  };
  return {
    at,
    of: editsOf,
    /** Goes away without the edit, as the review does something else. */
    drop: () => setAt(null),
    /** The key on selected lines, or with none, on the cursor's; `start` opens the field. False when it isn't that. */
    onKey: (e: KeyboardEvent, start: (at: Editing) => void): boolean => {
      if (typing(e.target) || !isKey(e.nativeEvent, "review.edit", mac)) return false;
      const selected = selectedLines(pane.current?.parentElement ?? null);
      const spot = selected ?? linesToAsk(pane.current?.parentElement ?? null);
      const file = files.find((f) => f.path === spot?.path);
      const lines =
        spot && file && editsOf(file) !== undefined
          ? linesToEdit(file, spot, cursorAt()?.column ?? 0, !selected)
          : null;
      if (!lines) return false;
      e.preventDefault();
      window.getSelection()?.removeAllRanges();
      start(lines);
      return true;
    },
    start: setAt,
    onLeave: () => {
      if (at) back.current = { path: at.path, caret: at.caret };
      setAt(null);
      if (refused.current) onRead();
      refused.current = false;
    },
    onSave: async (hunk: Hunk, caret: Caret) => {
      if (!at || !edit) return;
      refused.current = true;
      await edit(sessionId, at.path, hunk);
      refused.current = false;
      saved.current = { files, caret };
      onRead();
    },
  };
}
