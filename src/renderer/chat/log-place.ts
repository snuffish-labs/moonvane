// Where the chat's log is scrolled: at the bottom, following what comes; at the newest turn's start, where you land
// when you come back; or wherever you have scrolled it.

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { uncoverChat } from "../window/maximize.js";
import { mayMove } from "./motion.js";

/** How close to the bottom, in pixels, still counts as reading the newest output. */
const PIN_SLACK = 48;

const atBottom = (log: Element) => log.scrollHeight - log.scrollTop - log.clientHeight < PIN_SLACK;

/** Whether the newest turn is still under what you read. A hidden log is read by nobody. */
function isBelow(turn: Element | null, log: Element | null): boolean {
  if (!turn || !log || log.clientHeight === 0) return false;
  return turn.getBoundingClientRect().top > log.getBoundingClientRect().bottom - PIN_SLACK;
}

/** How tall the folded rows right over the newest turn are: two at most, and less than a third of the log. */
function rowsOver(turn: Element, log: Element): number {
  let over = 0;
  let row = turn.previousElementSibling;
  for (let i = 0; i < 2 && row?.getAttribute("aria-expanded") === "false"; i++) {
    const height = turn.getBoundingClientRect().top - row.getBoundingClientRect().top;
    if (height > log.clientHeight / 3) break;
    over = height;
    row = row.previousElementSibling;
  }
  return over;
}

/**
 * What you read at the log's top while it is `width` wide: a block of Claude's side, and where the top is in it, as a
 * share of its height, or how many pixels above it.
 */
type Reading = { block: Element; share: number; over: number; width: number };

/** The innermost block at the log's top. The user's side is passed: it sticks to the top, whatever is beside it. */
function readingIn(log: Element): Reading | null {
  const { top } = log.getBoundingClientRect();
  const reaches = (el: Element) => {
    const at = el.getBoundingClientRect();
    if (el.matches(".kd-turn-mine, .kd-sr-only") || at.bottom <= top + 1 || !at.height) return false;
    return !getComputedStyle(el).display.startsWith("inline");
  };
  let block = log;
  for (let next = [...log.children].find(reaches); next; next = [...next.children].find(reaches)) block = next;
  if (block === log) return null;
  const at = block.getBoundingClientRect();
  const over = Math.max(0, at.top - top);
  return { block, share: Math.max(0, top - at.top) / at.height, over, width: log.clientWidth };
}

/**
 * Puts what you read back at the log's top once lines have wrapped anew in a wider or narrower one. The browser's own
 * scroll anchoring doesn't: it passes a size container, as the log is.
 */
function readOn({ block, share, over, width }: Reading, log: Element): void {
  if (width === log.clientWidth || !log.contains(block)) return;
  const at = block.getBoundingClientRect();
  log.scrollTop += at.top + share * at.height - over - log.getBoundingClientRect().top;
}

interface PlaceProps {
  /** An empty session scrolls as one, message box and all, so following the log's end would take the box out of view. */
  follows: boolean;
  /** You write on what the log shows: it stays there, and follows again after. */
  holds: boolean;
  messages: readonly unknown[];
  /** What else moves the bottom when it changes. */
  cards: unknown;
  working: boolean;
  /** The newest turn waits on you, perhaps with a surface at the log's end. */
  waits: boolean;
  /** Which turn ended or waits on you, and how; null while the newest one runs or its end isn't known. */
  news: string | null;
}

/** The log's scrolling. `missed`: the newest turn ended, or waits, under the older ones you are reading. */
export function useLogPlace({ follows, holds, messages, cards, working, waits, news }: PlaceProps) {
  const log = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const newest = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const reading = useRef<Reading | null>(null);
  const now = useRef({ messages, working, waits, holds });
  now.current = { messages, working, waits, holds };
  const [missed, setMissed] = useState(false);

  /** Keeps what you read at the top if the log's width has changed since you got there. */
  const goOn = useCallback(() => {
    if (!log.current || !reading.current) return;
    readOn(reading.current, log.current);
    reading.current.width = log.current.clientWidth;
  }, []);

  const onScroll = useCallback(() => {
    // A scroll just before you switch away is told of once the log is hidden, where every place is its bottom.
    if (!log.current?.clientHeight) return;
    // While you drag the sidebar's edge, the last width's scroll is told of once the log has its next width.
    goOn();
    pinned.current = atBottom(log.current);
    reading.current = pinned.current ? null : readingIn(log.current);
    if (!isBelow(newest.current, log.current)) setMissed(false);
  }, [goOn]);

  /** Goes to the newest turn's start, at once or, when you ask for it, in a glide you can stop by scrolling. */
  const land = useCallback(
    (glides = false) => {
      if (!newest.current || !log.current) return;
      if (glides && mayMove(log.current)) {
        const { scrollTop, scrollHeight, clientHeight } = log.current;
        const last = scrollHeight - clientHeight;
        const down = newest.current.getBoundingClientRect().top - log.current.getBoundingClientRect().top;
        const top = down - rowsOver(newest.current, log.current);
        log.current.scrollBy({ top, behavior: "smooth" });
        if (scrollTop + top < last) return;
        // The strip goes on the way, and the message box may grow, so the log's end is further down than it was.
        const arrive = () => {
          if (log.current && log.current.scrollTop > last - 1) end.current?.scrollIntoView({ block: "end" });
        };
        log.current.addEventListener("scrollend", arrive, { once: true });
        return;
      }
      newest.current.scrollIntoView({ block: "start" });
      // A short turn stops lower, at the log's end, with those rows or more over it already.
      const over = newest.current.getBoundingClientRect().top - log.current.getBoundingClientRect().top;
      log.current.scrollTop -= Math.max(0, rowsOver(newest.current, log.current) - over);
      onScroll();
    },
    [onScroll],
  );

  /**
   * Goes to what `find` finds, then calls `then`. A turn that was opened for it isn't drawn yet, and the log goes to its
   * own place in the frame it is shown in, so this comes a frame later. Returns what calls it off.
   */
  const goTo = useCallback(
    (find: () => Element | null | undefined, then: () => void) => {
      let frame = requestAnimationFrame(() => {
        uncoverChat();
        frame = requestAnimationFrame(() => {
          find()?.scrollIntoView({ block: "center" });
          // The browser tells of it a frame later, and until then the log follows its end when anything is drawn again.
          onScroll();
          then();
        });
      });
      return () => cancelAnimationFrame(frame);
    },
    [onScroll],
  );

  const landed = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: new output or cards move the bottom.
  useEffect(() => {
    if (!follows || holds) return;
    const first = !landed.current && messages.length > 0;
    if (first) landed.current = true;
    if (first && !working && !waits) land();
    else if (pinned.current) end.current?.scrollIntoView({ block: "end" });
  }, [messages, cards, working, holds]);

  // What stands under the log (a queued message, a growing message box) takes its height from the log's bottom. A
  // session you switch away from is hidden, so its log has no height until you come back.
  useEffect(() => {
    if (!follows) return;
    let left: readonly unknown[] | null = null;
    const comeBack = (seen: readonly unknown[]) => {
      const { messages, working, waits } = now.current;
      // Scrolled up in a session where nothing has happened since, you go on where you were.
      if (!pinned.current && seen === messages) return goOn();
      if (waits || (pinned.current && working)) end.current?.scrollIntoView({ block: "end" });
      else land();
    };
    const resized = new ResizeObserver(() => {
      if (log.current?.clientHeight === 0) left ??= now.current.messages;
      else if (left) {
        comeBack(left);
        left = null;
      } else if (pinned.current && !now.current.holds) end.current?.scrollIntoView({ block: "end" });
      else goOn();
    });
    if (log.current) resized.observe(log.current);
    return () => resized.disconnect();
  }, [follows, land, goOn]);

  const was = useRef(news);
  useLayoutEffect(() => {
    if (was.current === news) return;
    was.current = news;
    setMissed(news !== null && isBelow(newest.current, log.current));
  }, [news]);

  return { log, end, newest, pinned: pinned as RefObject<boolean>, missed, onScroll, land, goTo };
}
