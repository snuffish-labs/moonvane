// A review left over a link to its work item comes back as it was: on its tab, with the reply you were writing.

import { type ReactNode, useContext, useEffect, useState } from "react";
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

/** The review's `data-view-focus`: it opens with the focus on itself, but back from a work item on that one's link. */
export const viewFocus = ({ item }: LeftOver, tab: ReviewTab) => (item !== null && tab === "overview" ? undefined : "");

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
