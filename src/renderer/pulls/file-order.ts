// How the Files tab lists a pull request's files: in Claude's suggested order, or by folder as a file explorer does.

import type { FileDiff } from "@moonvane/core";
import { type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { IN_VIEW_AT } from "../review/in-view.js";
import { inListOrder, type ListChapter, turn, turnAll } from "../review/tree.js";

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

/** The first file while it is in sight, which is the one being read at the top of the diffs. */
function firstIn(diffs: Element | null | undefined): { file: Element; top: number } | null {
  const file = diffs?.querySelector(".kd-review-file");
  if (!diffs || !file) return null;
  const { top } = file.getBoundingClientRect();
  return top < diffs.getBoundingClientRect().bottom ? { file, top } : null;
}

/**
 * The order of the files `listed` in Files, which every open review shares. `suggested` is the chapters of Claude's first
 * read, none when it has none; without a read there is no order to suggest, and the files go by folder. `narrowed` is the
 * chapter `listed` is narrowed to; call `keepPlace` before it changes. The rows you folded or opened
 * are kept while the review is open.
 */
export function useFileOrder(
  root: RefObject<HTMLElement | null>,
  listed: FileDiff[],
  suggested: readonly ListChapter[] | null,
  narrowed: number | null,
) {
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
  const chapters = picked ? null : suggested;
  const folders = chapters === null;
  const files = useMemo(() => inListOrder(listed, chapters), [listed, chapters]);
  const [turned, setTurned] = useState<ReadonlySet<string>>(new Set());
  // The diffs change with the list: the file being read goes back to where it was on the screen.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `folders` and `narrowed` are what moved the files.
  useLayoutEffect(() => {
    const was = reading.current;
    reading.current = null;
    const diffs = root.current?.querySelector(".kd-review-diffs");
    if (!diffs) return;
    // One that isn't in the chapter now read leaves its top to begin at.
    if (was && !diffs.contains(was.file)) diffs.scrollTop = 0;
    else if (was) diffs.scrollTop += was.file.getBoundingClientRect().top - was.top;
    // The file in view is found as the diffs scroll, and at their top nothing scrolls though another file is there now.
    else if (diffs.clientHeight > 0) diffs.dispatchEvent(new Event("scroll", { bubbles: true }));
  }, [folders, narrowed]);
  return {
    files,
    /** The chapters the list goes by; null when it goes by folder. */
    chapters,
    // The other order alone moves the files, so only then is there a place to keep.
    onFolders: (to: boolean) => to !== folders && keep(to),
    keepPlace: () => {
      const diffs = root.current?.querySelector(".kd-review-diffs");
      reading.current = placeIn(diffs) ?? firstIn(diffs);
    },
    turned,
    onTurn: (id: string) => setTurned(turn(turned, id)),
    onFoldAll: (fold: boolean) => setTurned(turnAll(turned, fold, listed, chapters)),
  };
}
