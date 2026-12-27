// A review left over a link in it comes back on its tab, with the reply you were writing.

import type { PushRange } from "@moonvane/azure-devops/protocol";
import { createContext, type ReactNode, type RefObject, useContext, useEffect, useRef, useState } from "react";
import { Linked } from "../linked.js";
import type { Spot } from "../review/comments.js";
import { backToWriting } from "../review/range.js";
import type { PullKey } from "../window/came-from.js";
import { WrittenOn } from "../written.js";
import { keyOf } from "./next.js";
import type { Filter, ReviewTab } from "./Threads.js";

/**
 * What a review is left with. `replyTo`: the thread a reply is being written to, with its words. `tab` and `thread`: the
 * tab shown and the thread shown in Threads. `filter` and `mine`: which threads its list shows. `range`: the pushes
 * compared in Files. `question`: what you were asking Claude.
 */
export type Left = {
  replyTo: number | null;
  replyText: string;
  pushBack: boolean;
  /** Whether that reply also resolves the thread. */
  resolve: boolean;
  tab: ReviewTab | null;
  thread: number | null | undefined;
  filter: Filter;
  mine: boolean;
  range: PushRange | null;
  question: { text: string; about: Spot | null };
};
/** `back`: the link you followed: an item or a pull request by its number, or a written one's address. */
type LeftOver = Left & { back: number | string | null };

// By pull request, while the app runs.
const lefts = new Map<string, LeftOver>();
const EMPTY: Left = {
  ...{ replyTo: null, replyText: "", pushBack: false, resolve: false, tab: null, thread: null, range: null },
  ...{ filter: "all", mine: false },
  question: { text: "", about: null },
};
const FRESH: LeftOver = { ...EMPTY, back: null };

/** Once the way back is forgotten, only what you were writing is still there. */
function wordsOf({ replyTo, replyText, pushBack, resolve, question }: Left): LeftOver {
  return { ...FRESH, ...(replyText.trim() && { replyTo, replyText, pushBack, resolve }), question };
}

type Keeps = {
  left: LeftOver;
  /** Whether Threads has opened since: it starts as it was left only once. */
  listed: RefObject<boolean>;
  now: RefObject<Partial<Left>>;
  /** Whether something would be lost, such as a comment being written: then no link is followed. */
  writing: RefObject<() => boolean>;
};
const Keeping = createContext<Keeps | null>(null);

/** How the pull request starts: as it was left over a link, once. */
export const useLeft = (): LeftOver => useContext(Keeping)?.left ?? FRESH;

/** How its Threads tab starts: as it was left over a link the first time, then as any does. */
export function useLeftList(): Pick<Left, "thread" | "filter" | "mine"> {
  const keeping = useContext(Keeping);
  const listed = keeping?.listed;
  const [left] = useState(() => (keeping && !keeping.listed.current ? keeping.left : FRESH));
  useEffect(() => {
    if (listed) listed.current = true;
  }, [listed]);
  return left;
}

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

/** Keeps links from being followed while `holds` answers that something would be lost. */
export function useHoldsLinks(holds: () => boolean): void {
  const writing = useContext(Keeping)?.writing;
  useEffect(() => {
    if (!writing) return;
    writing.current = holds;
    return () => {
      writing.current = () => false;
    };
  });
}

/** Where words are written that only the review keeps: a question on lines, and a suggestion being edited. */
const WORDS = ".kd-ask-under-input, [data-suggestion] textarea";

/** Gives the focus back to a comment or other `WORDS` being written in `review`; whether there are any. */
export function backToWords(review: HTMLElement | null): boolean {
  if (backToWriting(review)) return true;
  const boxes = review?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(WORDS) ?? [];
  const box = [...boxes].find((b) => b.value.trim());
  box?.focus();
  return box !== undefined;
}

/**
 * In Overview (`root`), gives the link you come back to the focus as it opens. Answers the `data-view-focus` of what has
 * it otherwise, which the link has instead then, unless it stands in another tab.
 */
export function useFocusBack(root: RefObject<HTMLElement | null>): "" | undefined {
  const [back, setBack] = useState((useContext(Linked)?.backFrom ?? null) !== null);
  useEffect(() => {
    const link = root.current?.querySelector<HTMLElement>(":is(.kd-linked, a)[data-view-focus]");
    if (link) link.focus();
    else setBack(false);
  }, [root]);
  return back ? undefined : "";
}

/** Around a pull request that is open: its links keep how it is when you follow one. */
export function KeepsReview({ pull, children }: { pull: PullKey; children: ReactNode }) {
  const key = keyOf(pull);
  const links = useContext(Linked);
  const returned = links?.returned === key;
  const [left] = useState(() => {
    const was = lefts.get(key) ?? FRESH;
    return returned ? was : wordsOf(was);
  });
  useEffect(() => void lefts.delete(key), [key]);
  const now = useRef<Partial<Left>>({});
  const writing = useRef(() => false);
  const listed = useRef(false);
  // The link you followed, until the review shows again.
  const followed = useRef<Element | null>(null);
  // A session's review stays behind the view you went to, as you left it: only its link needs the focus back.
  useEffect(() => {
    const link = followed.current;
    if (link === null || link.closest("[hidden]")) return;
    followed.current = null;
    lefts.delete(key);
    // After the window has given the view the focus, in this same round of effects.
    if (returned && link instanceof HTMLElement) queueMicrotask(() => link.focus());
  });
  const leave = (back: number | string, go: () => void) => {
    if (writing.current()) return;
    followed.current = document.activeElement;
    lefts.set(key, { ...EMPTY, ...now.current, back });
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
      <Keeping value={{ left, listed, now, writing }}>
        <WrittenOn on={{ pull }} back={left.back}>
          {children}
        </WrittenOn>
      </Keeping>
    </Linked>
  );
}
