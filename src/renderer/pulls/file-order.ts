// How the Files tab lists a pull request's files: in Claude's suggested order, or by folder as a file explorer does.

import type { FileDiff } from "@moonvane/core";
import { type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { generatedLast } from "../review/generated.js";
import { IN_VIEW_AT } from "../review/in-view.js";
import { inFolderOrder } from "./tree.js";

/** Kept on this computer, so the next review and the next start list files the same way. */
const STORE = "moonvane.pullFiles";

const listeners = new Set<() => void>();
const keep = (folders: boolean) => {
  localStorage.setItem(STORE, folders ? "folders" : "suggested");
  for (const fn of listeners) fn();
};

/** The file being read in the diffs and where its top is; null at the top of them, or above their first file. */
function placeIn(diffs: Element | null | undefined): { file: Element; top: number } | null {
  if (!diffs || diffs.scrollTop === 0) return null;
  const region = diffs.getBoundingClientRect();
  const line = region.top + region.height * IN_VIEW_AT;
  const file = [...diffs.querySelectorAll(".kd-review-file")].findLast((f) => f.getBoundingClientRect().top <= line);
  return file ? { file, top: file.getBoundingClientRect().top } : null;
}

/**
 * The order of the files `listed` in Files, which every open review shares. `suggested` is whether Claude's first read
 * gives them an order; without one they go by folder. The folders you folded are kept while the review is open.
 */
export function useFileOrder(root: RefObject<HTMLElement | null>, listed: FileDiff[], suggested: boolean) {
  const reading = useRef<ReturnType<typeof placeIn>>(null);
  // Every open review reorders when one is switched, so each notes its own place before it draws again.
  const subscribe = useCallback(
    (draw: () => void) => {
      const onChange = () => {
        reading.current = placeIn(root.current?.querySelector(".kd-review-diffs"));
        draw();
      };
      listeners.add(onChange);
      return () => {
        listeners.delete(onChange);
      };
    },
    [root],
  );
  const picked = useSyncExternalStore(subscribe, () => localStorage.getItem(STORE) === "folders");
  const folders = picked || !suggested;
  const files = useMemo(() => (folders ? generatedLast(inFolderOrder(listed)) : listed), [folders, listed]);
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  // The diffs change order with the list: the file being read goes back to where it was on the screen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `folders` is what moved the files.
  useLayoutEffect(() => {
    const was = reading.current;
    reading.current = null;
    const diffs = root.current?.querySelector(".kd-review-diffs");
    if (!diffs) return;
    if (was) diffs.scrollTop += was.file.getBoundingClientRect().top - was.top;
    // The file in view is found as the diffs scroll, and at their top nothing scrolls though another file is there now.
    else if (diffs.clientHeight > 0) diffs.dispatchEvent(new Event("scroll", { bubbles: true }));
  }, [folders]);
  return {
    files,
    folders,
    onFolders: keep,
    shut,
    onShut: (folder: string) => {
      const next = new Set(shut);
      if (!next.delete(folder)) next.add(folder);
      setShut(next);
    },
  };
}
