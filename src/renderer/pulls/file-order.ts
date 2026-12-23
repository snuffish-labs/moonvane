// How the Files tab lists a pull request's files: in Claude's suggested order, or by folder as a file explorer does.

import type { FileDiff } from "@moonvane/core";
import { type RefObject, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { generatedLast } from "../review/generated.js";
import { inFolderOrder } from "./tree.js";

/** Kept on this computer, so the next review and the next start list files the same way. */
const STORE = "moonvane.pullFiles";

const listeners = new Set<() => void>();
const onChange = (fn: () => void) => {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
};
const keep = (folders: boolean) => {
  localStorage.setItem(STORE, folders ? "folders" : "suggested");
  for (const fn of listeners) fn();
};

/**
 * The order of the files `listed` in Files, which every open review shares. `suggested` is whether Claude's first read
 * gives them an order; without one they go by folder. The folders you folded are kept while the review is open.
 */
export function useFileOrder(root: RefObject<HTMLElement | null>, listed: FileDiff[], suggested: boolean) {
  const picked = useSyncExternalStore(onChange, () => localStorage.getItem(STORE) === "folders");
  const folders = picked || !suggested;
  const files = useMemo(() => (folders ? generatedLast(inFolderOrder(listed)) : listed), [folders, listed]);
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const reading = useRef<{ file: Element; top: number } | null>(null);
  // The diffs change order with the list: the file being read goes back to where it was on the screen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `folders` is what moved the files.
  useLayoutEffect(() => {
    const was = reading.current;
    reading.current = null;
    const diffs = was?.file.closest(".kd-review-diffs");
    if (was && diffs) diffs.scrollTop += was.file.getBoundingClientRect().top - was.top;
  }, [folders]);
  return {
    files,
    folders,
    /** `path` is the file in view. At the top of the diffs nothing is read yet, so there the new first file shows. */
    onFolders: (on: boolean, path: string | undefined) => {
      const diffs = root.current?.querySelector(".kd-review-diffs");
      const file = [...(diffs?.querySelectorAll(".kd-review-file") ?? [])].find(
        (f) => f.getAttribute("aria-label") === path,
      );
      if (on !== folders && diffs && diffs.scrollTop > 0 && file)
        reading.current = { file, top: file.getBoundingClientRect().top };
      keep(on);
    },
    shut,
    onShut: (folder: string) => {
      const next = new Set(shut);
      if (!next.delete(folder)) next.add(folder);
      setShut(next);
    },
  };
}
