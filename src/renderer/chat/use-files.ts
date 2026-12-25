import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type AttachedFile, addFiles, fileToAttach, splitFiles } from "./files.js";

interface Draft {
  draft: string;
  setDraft: (text: string) => void;
}

const NO_PROBLEMS: readonly string[] = [];

/**
 * The files that go with your next message, and why the last files you tried can't, until you change them or send.
 * Reads go through a ref, as the pasted images' do: a file still being checked when you send must not bring back the
 * ones just sent.
 */
export function useFiles({ draft, setDraft }: Draft, pathOf: (file: File) => string) {
  const [files, setState] = useState<readonly AttachedFile[]>([]);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const current = useRef(files);
  const set = useCallback((next: readonly AttachedFile[]) => {
    current.current = next;
    setState(next);
  }, []);
  // A message with files that comes back in the box, by a rewind or since it didn't go, has them back as files.
  useLayoutEffect(() => {
    const { words, files: back } = splitFiles(draft);
    if (back.length === 0) return;
    setDraft(words);
    const now = current.current;
    set([...now, ...back.filter((path) => !now.some((f) => f.path === path)).map((path) => ({ path }))]);
  }, [draft, setDraft, set]);
  /** Attaches the files that can go, and says why the others can't. */
  const attach = useCallback(
    async (picked: File[]) => {
      setProblems(NO_PROBLEMS);
      const read = await Promise.allSettled(picked.map((f) => fileToAttach(f, pathOf)));
      const said = read.flatMap((r) => {
        if (r.status === "fulfilled") return [];
        return [r.reason instanceof Error ? r.reason.message : String(r.reason)];
      });
      const added = addFiles(
        current.current,
        read.flatMap((r) => (r.status === "fulfilled" ? [r.value] : [])),
      );
      if ("problem" in added) said.push(added.problem);
      else set(added.list);
      if (said.length) setProblems([said.join(" ")]);
    },
    [pathOf, set],
  );
  const remove = useCallback(
    (path: string) => {
      setProblems(NO_PROBLEMS);
      set(current.current.filter((f) => f.path !== path));
    },
    [set],
  );
  /** Empties the list and returns the paths that were in it, for the message being sent. */
  const take = useCallback(() => {
    setProblems(NO_PROBLEMS);
    const list = current.current;
    if (list.length) set([]);
    return list.map((f) => f.path);
  }, [set]);
  return useMemo(() => ({ files, problems, attach, remove, take }), [files, problems, attach, remove, take]);
}

export type FilesInBox = ReturnType<typeof useFiles>;
