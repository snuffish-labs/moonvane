import { useEffect, useMemo, useState } from "react";
import { errorText } from "../error-text.js";
import { matchFiles, type NamedFile } from "./file-names.js";

export type ReadFiles = () => Promise<readonly NamedFile[]>;
type Answer = { by: ReadFiles; files: readonly NamedFile[]; problem: string | null };

const NONE: readonly NamedFile[] = [];

/**
 * The files `@` finds for what is `typed` after it; undefined while none is being named. They are read again each time
 * an `@` is typed, as Claude makes new ones; those read before stand until then.
 */
export function useFileNames(typed: string | undefined, read: ReadFiles | undefined) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const asks = typed !== undefined;
  useEffect(() => {
    if (!asks || !read) return;
    let on = true;
    read().then(
      (files) => on && setAnswer({ by: read, files, problem: null }),
      (err: unknown) =>
        on && setAnswer({ by: read, files: NONE, problem: `Can't list the files for @: ${errorText(err)}` }),
    );
    return () => {
      on = false;
    };
  }, [asks, read]);
  const its = answer?.by === read ? answer : null;
  const files = its?.files ?? NONE;
  const found = useMemo(() => (typed === undefined ? NONE : matchFiles(files, typed)), [files, typed]);
  return { found, isRead: its !== null && its.problem === null, problem: asks && its ? its.problem : null };
}
