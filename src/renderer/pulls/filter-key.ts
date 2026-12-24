import { type KeyboardEvent, type RefObject, useEffect, useState } from "react";
import { typing } from "../keys.js";
import type { ReviewTab } from "./Threads.js";

/**
 * `/` in Files: the focus goes to the file list's filter, once `showList` has brought the list back from where it was
 * hidden. ⌘P, a session's key for it, is the palette here.
 */
export function useFilterKey(
  root: RefObject<HTMLElement | null>,
  shown: { tab: ReviewTab; lens: "files" | "chapters" },
  showList: () => void,
) {
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (!asked) return;
    root.current?.querySelector<HTMLInputElement>(".kd-review-filter input")?.focus();
    setAsked(false);
  }, [root, asked]);
  return {
    // With ⇧ or ⌥ as it is typed on some layouts; a sheet over the review keeps its keys.
    is: (e: KeyboardEvent) =>
      e.key === "/" &&
      shown.tab === "files" &&
      shown.lens === "files" &&
      !(e.metaKey || e.ctrlKey || typing(e.target)) &&
      (e.target as Element).closest('[role="dialog"]') === null,
    act: () => {
      showList();
      setAsked(true);
    },
  };
}
