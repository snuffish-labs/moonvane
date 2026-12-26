// A review left over a link to its work item comes back as it was: on its tab, with the reply you were writing.

import { type ReactNode, type RefObject, useContext, useEffect, useState } from "react";
import { Linked } from "../linked.js";
import type { ReviewTab } from "./Threads.js";

/** `replyTo`: the thread a reply is being written to, with its words. */
export type Left = { tab: ReviewTab; replyTo: number | null; replyText: string };
/** `item`: the work item whose link you followed. */
type LeftOver = Left & { item: number | null };

// By pull request, while the app runs.
const lefts = new Map<string, LeftOver>();
const FRESH: LeftOver = { item: null, tab: "files", replyTo: null, replyText: "" };

/** How the review `key` starts: as it was left over a link, once, else on Files. */
export function useLeft(key: string): LeftOver {
  const [left] = useState(() => lefts.get(key) ?? FRESH);
  useEffect(() => void lefts.delete(key), [key]);
  return left;
}

/**
 * Gives Overview (`root`) the focus as it opens, or the link you come back to in it. Answers its `data-view-focus`, which
 * that link has instead then.
 */
export function useFocusBack(root: RefObject<HTMLElement | null>): "" | undefined {
  const back = typeof useContext(Linked)?.backFrom === "number";
  useEffect(() => {
    const link = root.current?.querySelector<HTMLElement>(".kd-linked[data-view-focus]");
    (link ?? root.current)?.focus();
  }, [root]);
  return back ? undefined : "";
}

/** Around what holds the links, it keeps how the review `is` when you follow one. */
export function KeepsReview(props: { of: string; is: Left; backFrom: number | null; children: ReactNode }) {
  const { of: key, is, backFrom, children } = props;
  const links = useContext(Linked);
  const keeping = links && {
    ...links,
    backFrom,
    onItem: (...[item, pull]: Parameters<typeof links.onItem>) => {
      lefts.set(key, { ...is, item: item.id });
      links.onItem(item, pull);
    },
  };
  return <Linked value={keeping}>{children}</Linked>;
}
