import { useEffect, useMemo, useState } from "react";
import type { FolderFiles } from "../../main/sessions/folder-files.js";
import { errorText } from "../error-text.js";
import { matchFiles, type NamedFile, namedFiles } from "./file-names.js";

type Answer = { files: readonly NamedFile[]; problems: readonly string[] };
export type ReadFiles = () => Promise<Answer>;

const NONE: Answer = { files: [], problems: [] };
const NO_CHANGES: ReadonlySet<string> = new Set();

/** What the message box takes of main's answer; `from` is the folder paths are written from, null for whole ones. */
export const answerOf = (read: readonly FolderFiles[], from: string | null, changed = NO_CHANGES): Answer => ({
  files: namedFiles(read, changed, from),
  problems: read.flatMap(({ folder, problem }) =>
    problem === undefined ? [] : [`Can't list the files in ${folder}: ${problem}`],
  ),
});

/**
 * The files `@` finds for what is `typed` after it; undefined while none is being named. They are read again each time
 * an `@` is typed, as Claude makes new ones; those read before stand until then.
 */
export function useFileNames(typed: string | undefined, read: ReadFiles | undefined) {
  const [last, setLast] = useState<{ by: ReadFiles; answer: Answer } | null>(null);
  const asks = typed !== undefined;
  useEffect(() => {
    if (!asks || !read) return;
    let on = true;
    read()
      .catch((err: unknown): Answer => ({ files: [], problems: [`Can't list the files for @: ${errorText(err)}`] }))
      .then((answer) => on && setLast({ by: read, answer }));
    return () => {
      on = false;
    };
  }, [asks, read]);
  const { files, problems } = last && last.by === read ? last.answer : NONE;
  const found = useMemo(() => (typed === undefined ? NONE.files : matchFiles(files, typed)), [files, typed]);
  return { found, problems: asks ? problems : NONE.problems };
}
