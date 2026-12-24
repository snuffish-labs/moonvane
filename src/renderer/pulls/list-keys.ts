import { type KeyboardEvent, type RefObject, useEffect, useState } from "react";
import { typing } from "../keys.js";

/** Where a key takes the list: to its filter, or to the open chapter, with the focus or only into sight. */
type Goal = "filter" | "chapter" | "sight";

function reach(review: HTMLElement | null, goal: Goal, open: number): void {
  const filter = review?.querySelector<HTMLElement>(".kd-review-filter input");
  if (goal === "filter") {
    filter?.focus();
    return;
  }
  const chapter = review?.querySelector<HTMLElement>(`.kd-tree-row[data-chapter="${open}"] button`);
  if (goal === "sight") chapter?.scrollIntoView?.({ block: "nearest" });
  // A read without chapters, or a filter that keeps none of this one's files, leaves the list's first row.
  else (chapter ?? review?.querySelector<HTMLElement>(".kd-tree-row button") ?? filter)?.focus();
}

/**
 * The keys that go to the file list, in Files: `/` to its filter, and ⇧C to Claude's chapters with the focus on the
 * open one, by index `open`. `showList` brings the list back from where it was hidden, and `suggest` puts it under the
 * chapters; null while there is no first read to order it by. ⌘P, a session's key for the filter, is the palette here.
 */
export function useListKeys(
  root: RefObject<HTMLElement | null>,
  onFiles: boolean,
  showList: () => void,
  suggest: (() => void) | null,
  open: number,
) {
  const [goal, setGoal] = useState<Goal | null>(null);
  useEffect(() => {
    if (goal === null) return;
    // Once the list is drawn: another order can put another file in view, whose chapter opens.
    reach(root.current, goal, open);
    setGoal(null);
  }, [root, goal, open]);
  // With ⇧ or ⌥ as / is typed on some layouts; a sheet over the review keeps its keys.
  const here = (e: KeyboardEvent) =>
    onFiles &&
    !(e.metaKey || e.ctrlKey || typing(e.target)) &&
    (e.target as Element).closest('[role="dialog"]') === null;
  return {
    keys: [
      {
        is: (e: KeyboardEvent) => e.key === "/" && here(e),
        act: () => {
          showList();
          setGoal("filter");
        },
      },
      {
        is: (e: KeyboardEvent) => e.key === "C" && e.shiftKey && !e.altKey && suggest !== null && here(e),
        act: () => {
          showList();
          suggest?.();
          setGoal("chapter");
        },
      },
    ],
    /** After ]] or [[ opened another chapter: into sight, and with the focus when that is in the list. */
    toChapter: () => setGoal(document.activeElement?.closest(".kd-tree") ? "chapter" : "sight"),
  };
}
