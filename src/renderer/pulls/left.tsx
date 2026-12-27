// A review left over a link in it comes back on its tab, with the reply you were writing.

import { createContext, type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from "react";
import { Linked } from "../linked.js";
import type { Spot } from "../review/comments.js";
import { backToWriting } from "../review/range.js";
import type { PullKey } from "../window/came-from.js";
import { WrittenOn } from "../written.js";
import { keyOf } from "./next.js";
import type { ReviewTab } from "./Threads.js";

/**
 * What a review is left with. `replyTo`: the thread a reply is being written to, with its words. `tab` and `thread`: the
 * tab shown and the thread picked in Threads. `question`: what you were asking Claude.
 */
export type Left = {
  replyTo: number | null;
  replyText: string;
  pushBack: boolean;
  tab: ReviewTab | null;
  thread: number | null;
  question: { text: string; about: Spot | null };
};
/** `back`: the link you followed: an item or a pull request by its number, or a written one's address. */
type LeftOver = Left & { back: number | string | null; start: number | null };

// By pull request, while the app runs.
const lefts = new Map<string, LeftOver>();
const EMPTY: Left = {
  ...{ replyTo: null, replyText: "", pushBack: false, tab: null, thread: null },
  question: { text: "", about: null },
};
const FRESH: LeftOver = { ...EMPTY, back: null, start: null };

type Keeps = {
  left: LeftOver;
  now: RefObject<Partial<Left>>;
  /** Whether a comment is being written that would be lost: then it has the focus again, and no link is followed. */
  writing: RefObject<() => boolean>;
};
const Keeping = createContext<Keeps | null>(null);

/** How the pull request starts: as it was left over a link, once. */
export const useLeft = (): LeftOver => useContext(Keeping)?.left ?? FRESH;

/** Says what a part of it holds now, which is kept when you follow a link. */
export function useStays(is: Partial<Left>): void {
  const now = useContext(Keeping)?.now;
  useEffect(() => {
    if (!now) return;
    now.current = { ...now.current, ...is };
    return () => {
      now.current = Object.fromEntries(Object.entries(now.current).filter(([what]) => !(what in is)));
    };
  });
}

/** Keeps links in `review` from being followed while a comment in it holds words. */
export function useHoldsLinks(review: RefObject<HTMLElement | null>): void {
  const writing = useContext(Keeping)?.writing;
  useEffect(() => {
    if (writing) writing.current = () => backToWriting(review.current);
  }, [writing, review]);
}

/**
 * In Overview (`root`), gives the link you come back to the focus as it opens. Answers the `data-view-focus` of what has
 * it otherwise, which the link has instead then.
 */
export function useFocusBack(root: RefObject<HTMLElement | null>): "" | undefined {
  const back = (useContext(Linked)?.backFrom ?? null) !== null;
  useEffect(() => root.current?.querySelector<HTMLElement>(":is(.kd-linked, a)[data-view-focus]")?.focus(), [root]);
  return back ? undefined : "";
}

/** Around a pull request that is open: its links keep how it is when you follow one. `start`: the thread it opens on. */
export function KeepsReview(props: { pull: PullKey; start?: number | null; children: ReactNode }) {
  const { pull, start = null, children } = props;
  const key = keyOf(pull);
  const [left] = useState(() => {
    const kept = lefts.get(key);
    // Asked for on another thread, it isn't on the way back.
    return kept?.start === start ? kept : FRESH;
  });
  useEffect(() => void lefts.delete(key), [key]);
  const now = useRef<Partial<Left>>({});
  const writing = useRef(() => false);
  const links = useContext(Linked);
  const leave = (back: number | string, go: () => void) => {
    if (writing.current()) return;
    lefts.set(key, { ...EMPTY, ...now.current, back, start });
    go();
  };
  const keeping = links && {
    ...links,
    backFrom: left.back,
    onItem: (...[item, on, written]: Parameters<typeof links.onItem>) =>
      leave(written ?? item.id, () => links.onItem(item, on, written)),
    toPull: (...[to, on, written]: Parameters<typeof links.toPull>) => {
      const open = links.toPull(to, on, written);
      return open && (() => leave(written ?? to.id, open));
    },
  };
  return (
    <Linked value={keeping}>
      <Keeping value={{ left, now, writing }}>
        <WrittenOn on={{ pull }} back={left.back}>
          {children}
        </WrittenOn>
      </Keeping>
    </Linked>
  );
}
