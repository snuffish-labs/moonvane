import type { FileDiff } from "@moonvane/core";
import { type UIEvent, useCallback, useState } from "react";

/** How far down the diffs a file's top must have passed for the file to be the one in view, as a share of them. */
export const IN_VIEW_AT = 1 / 3;

/** Whether `inner`'s box shows any part inside `outer`'s. */
const overlaps = (inner: DOMRect, outer: DOMRect) => inner.top < outer.bottom && inner.bottom > outer.top;

/**
 * The file in view in the diffs: the one the focus went to (a pick in the tree, V's target) while any of it shows, else
 * the last whose top has passed a third of the way down the diffs as they scroll, else the first of `files`, as at the
 * diffs' very top. The diffs take `onScroll` and `onFocus`, and they or what they are drawn with take `onShown` as their
 * ref: drawn anew, they start at their top. `whole` is how many lines it has, once its view has read it and said so
 * (`onRead`).
 */
export function useFileInView(files: readonly FileDiff[]) {
  const [inView, setInView] = useState<string | null>(null);
  // By blob, so a diff loaded again keeps the length of a file that is the same.
  const [read, setRead] = useState<ReadonlyMap<string | null, number>>(new Map());
  const file = files.find((f) => f.path === inView) ?? files[0];
  const onShown = useCallback((drawn: HTMLElement | null) => {
    if (drawn) setInView(null);
  }, []);
  return {
    file,
    onShown,
    /** Back to the first file, for diffs that go away. */
    restart: () => setInView(null),
    whole: (file && read.get(file.blob)) ?? null,
    onRead: (f: FileDiff, count: number) => setRead((was) => new Map(was).set(f.blob, count)),
    onScroll: (e: UIEvent<HTMLElement>) => {
      const region = e.currentTarget.getBoundingClientRect();
      // A short file picked near the end can't scroll up to the line, so the one before it would take its place.
      const focused = document.activeElement?.closest<HTMLElement>(".kd-review-file");
      if (focused && e.currentTarget.contains(focused) && overlaps(focused.getBoundingClientRect(), region)) return;
      if (e.currentTarget.scrollTop <= 0) {
        setInView(null);
        return;
      }
      const line = region.top + region.height * IN_VIEW_AT;
      const passed = [...e.currentTarget.querySelectorAll<HTMLElement>(".kd-review-file")].filter(
        (f) => f.getBoundingClientRect().top <= line,
      );
      setInView(passed.at(-1)?.getAttribute("aria-label") ?? null);
    },
    onFocus: (e: { target: EventTarget }) => {
      const file = e.target instanceof Element ? e.target.closest(".kd-review-file") : null;
      if (file) setInView(file.getAttribute("aria-label"));
    },
  };
}
