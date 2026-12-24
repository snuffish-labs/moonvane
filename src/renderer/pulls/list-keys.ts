import { type KeyboardEvent, type RefObject, useEffect, useState } from "react";
import { typing } from "../keys.js";

/**
 * Where a key takes the list: to its filter, or to the open chapter, with the focus or, with `stays`, which has it, only
 * once that is gone.
 */
type Goal = "filter" | "chapter" | { stays: Element };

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
    // The list goes to a chapter itself (`asked`), unless it is empty.
    if (goal === "filter" || (goal === "chapter" && !root.current?.querySelector(".kd-tree-row")))
      root.current?.querySelector<HTMLElement>(".kd-review-filter input")?.focus();
    setGoal(null);
  }, [root, goal]);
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
    /** The chapter to go to, for the list; null while no key asks for one. */
    asked: goal === null || goal === "filter" ? null : { chapter: open, stays: goal === "chapter" ? null : goal.stays },
    /** After ]] or [[ opened another chapter: into sight. The focus goes along only from a row that goes. */
    toChapter: () => setGoal({ stays: document.activeElement?.closest(".kd-tree-row") ?? document.body }),
  };
}
