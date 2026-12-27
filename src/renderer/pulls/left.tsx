// A review left over a link in it comes back on its tab, with the reply you were writing.

import { createContext, type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from "react";
import { Linked } from "../linked.js";
import type { PullKey } from "../window/came-from.js";
import { WrittenOn } from "../written.js";
import { keyOf } from "./next.js";
import type { ReviewTab } from "./Threads.js";

/** `replyTo`: the thread a reply is being written to, with its words. `tab`: null in the author view, which has its own. */
export type Left = { replyTo: number | null; replyText: string; pushBack: boolean; tab: ReviewTab | null };
/** `back`: the link you followed: a work item by its number, or the address of one written in a text. */
type LeftOver = Left & { back: number | string | null };

// By pull request, while the app runs.
const lefts = new Map<string, LeftOver>();
const FRESH: LeftOver = { back: null, replyTo: null, replyText: "", pushBack: false, tab: null };

const Keeping = createContext<{ left: LeftOver; now: RefObject<Left> } | null>(null);

/** How the pull request starts: as it was left over a link, once. */
export const useLeft = (): LeftOver => useContext(Keeping)?.left ?? FRESH;

/** Says how it is now, which is kept when you follow a link. */
export function useStays({ replyTo, replyText, pushBack, tab }: Left): void {
  const now = useContext(Keeping)?.now;
  useEffect(() => {
    if (!now) return;
    now.current = { replyTo, replyText, pushBack, tab };
    return () => {
      now.current = FRESH;
    };
  }, [now, replyTo, replyText, pushBack, tab]);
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

/** Around a pull request that is open: its links keep how it is when you follow one. */
export function KeepsReview({ pull, children }: { pull: PullKey; children: ReactNode }) {
  const key = keyOf(pull);
  const [left] = useState(() => lefts.get(key) ?? FRESH);
  useEffect(() => void lefts.delete(key), [key]);
  const now = useRef<Left>(FRESH);
  const links = useContext(Linked);
  const leave = (back: number | string) => lefts.set(key, { ...now.current, back });
  const keeping = links && {
    ...links,
    backFrom: left.back,
    onItem: (...[item, on, written]: Parameters<typeof links.onItem>) => {
      leave(written ?? item.id);
      links.onItem(item, on, written);
    },
    toPull: (...[to, on, written]: Parameters<typeof links.toPull>) => {
      const open = links.toPull(to, on, written);
      return (
        open &&
        (() => {
          leave(written ?? to.id);
          open();
        })
      );
    },
  };
  return (
    <Linked value={keeping}>
      <Keeping value={{ left, now }}>
        <WrittenOn on={{ pull }} back={left.back}>
          {children}
        </WrittenOn>
      </Keeping>
    </Linked>
  );
}
