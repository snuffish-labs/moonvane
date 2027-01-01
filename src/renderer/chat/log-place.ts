// Where the chat's log is scrolled: at the bottom, where you land each time you go to the session, following what
// comes; or wherever you have scrolled it.

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { uncoverChat } from "../window/maximize.js";
import { measureAnew } from "./far-replies.js";
import { mayMove } from "./motion.js";

/** How close to the bottom, in pixels, still counts as reading the newest output. */
const PIN_SLACK = 48;

const atBottom = (log: Element) => log.scrollHeight - log.scrollTop - log.clientHeight < PIN_SLACK;

/** Whether the newest turn is still under what you read. A hidden log is read by nobody. */
function isBelow(turn: Element | null, log: Element | null): boolean {
  if (!turn || !log || log.clientHeight === 0) return false;
  return turn.getBoundingClientRect().top > log.getBoundingClientRect().bottom - PIN_SLACK;
}

/** How tall the folded rows right over the newest turn are, with the line of a removed one: two at most, and less than a third of the log. */
function rowsOver(turn: Element, log: Element): number {
  let over = 0;
  let row = turn.previousElementSibling;
  for (let i = 0; i < 2 && row?.matches('[aria-expanded="false"], [data-removed]'); i++) {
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
  /** Whether the session is the one you are at, whatever stands over its chat; each time it gets so, you land. */
  inView: boolean;
  /** You write on what the log shows: it stays there, and follows again after. */
  holds: boolean;
  messages: readonly unknown[];
  /** What else moves the bottom when it changes. */
  cards: unknown;
  working: boolean;
  /** Which turn ended or waits on you, and how; null while the newest one runs or its end isn't known. */
  news: string | null;
}

/** The log's scrolling. `missed`: the newest turn ended, or waits, under the older ones you are reading. */
export function useLogPlace({ follows, inView, holds, messages, cards, working, news }: PlaceProps) {
  const log = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const newest = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const reading = useRef<Reading | null>(null);
  const now = useRef({ messages, holds });
  now.current = { messages, holds };
  /** Where the log was when it last went to its end. */
  const endedAt = useRef(0);
  /** Keeps you at the end you just landed on while more is drawn there; null once you have pressed or scrolled. */
  const settling = useRef<ResizeObserver | null>(null);
  const [missed, setMissed] = useState(false);

  const toEnd = useCallback(() => {
    end.current?.scrollIntoView({ block: "end" });
    endedAt.current = log.current?.scrollTop ?? 0;
  }, []);
  /** The frame that ends what follows the log's end, and whether more came since it last went there. */
  const following = useRef<{ frame: number; more: boolean } | null>(null);

  /**
   * Follows what comes: at once, and for all that comes in the same frame once more before it is painted, since each
   * time lays the log out. The frame is asked for first, so what a turn's end moves then finds the log at its end.
   */
  const follow = useCallback(() => {
    if (following.current) {
      following.current.more = true;
      return;
    }
    const frame = requestAnimationFrame(() => {
      const more = following.current?.more;
      following.current = null;
      if (more && pinned.current && !now.current.holds) toEnd();
    });
    following.current = { frame, more: false };
    toEnd();
  }, [toEnd]);
  const leave = useCallback(() => {
    if (following.current) cancelAnimationFrame(following.current.frame);
    following.current = null;
  }, []);
  useEffect(() => leave, [leave]);
  const settled = useCallback(() => {
    settling.current?.disconnect();
    settling.current = null;
  }, []);

  /** Keeps what you read at the top if the log's width has changed since you got there. */
  const goOn = useCallback(() => {
    if (!log.current || !reading.current) return;
    readOn(reading.current, log.current);
    reading.current.width = log.current.clientWidth;
  }, []);

  const onScroll = useCallback(() => {
    // A scroll just before you switch away is told of once the log is hidden, where every place is its bottom.
    if (!log.current?.clientHeight) return;
    measureAnew(log.current);
    // While you drag the sidebar's edge, the last width's scroll is told of once the log has its next width.
    goOn();
    // What came since the log went to its end stands under it until the frame goes on; only a scroll up leaves it.
    const behind = following.current?.more === true && log.current.scrollTop >= endedAt.current - 1;
    pinned.current = (behind && pinned.current) || atBottom(log.current);
    if (!pinned.current) leave();
    // Growth alone leaves the log where it was; you, or a screen reader, moved it up.
    if (!pinned.current && log.current.scrollTop < endedAt.current) settled();
    reading.current = pinned.current ? null : readingIn(log.current);
    if (!isBelow(newest.current, log.current)) setMissed(false);
  }, [goOn, leave, settled]);

  /** Looks where the log is after something other than a scroll of yours moved it, or what is in it. */
  const look = useCallback(() => {
    leave();
    onScroll();
  }, [leave, onScroll]);

  /** What waits for the log to stand still, while it scrolls; null once it does. */
  const waits = useRef<(() => void)[] | null>(null);
  const onScrolled = useCallback(() => {
    if (log.current?.clientHeight) waits.current ??= [];
    onScroll();
  }, [onScroll]);
  const onScrollEnd = useCallback(() => {
    const ready = waits.current ?? [];
    waits.current = null;
    for (const go of ready) go();
  }, []);

  /**
   * Has `draw` change how tall `what` in the log is, as an image does once it is read: at the log's end you stay there,
   * and what you read under it stays in place. That moves the log, which would stop a scroll or a glide, so it waits
   * for the end of one.
   */
  const grows = useCallback(
    (what: Element, draw: () => void) => {
      const go = () => {
        const chat = log.current;
        if (!chat?.contains(what)) return;
        const isAbove = what.getBoundingClientRect().bottom <= chat.getBoundingClientRect().top;
        const { scrollTop, scrollHeight } = chat;
        flushSync(draw);
        if (pinned.current && !now.current.holds) toEnd();
        // By what the log grew: images side by side share their row's height.
        else if (isAbove) chat.scrollTop = scrollTop + chat.scrollHeight - scrollHeight;
      };
      if (waits.current) waits.current.push(go);
      else go();
    },
    [toEnd],
  );

  /** Goes to the newest turn's start, in a glide you can stop by scrolling, or at once where nothing may move. */
  const jump = useCallback(() => {
    if (!newest.current || !log.current) return;
    if (mayMove(log.current)) {
      const { scrollTop, scrollHeight, clientHeight } = log.current;
      const last = scrollHeight - clientHeight;
      const down = newest.current.getBoundingClientRect().top - log.current.getBoundingClientRect().top;
      const top = down - rowsOver(newest.current, log.current);
      log.current.scrollBy({ top, behavior: "smooth" });
      if (scrollTop + top < last) return;
      // The strip goes on the way, and the message box may grow, so the log's end is further down than it was.
      const arrive = () => {
        if (log.current && log.current.scrollTop > last - 1) toEnd();
      };
      log.current.addEventListener("scrollend", arrive, { once: true });
      return;
    }
    newest.current.scrollIntoView({ block: "start" });
    // A short turn stops lower, at the log's end, with those rows or more over it already.
    const over = newest.current.getBoundingClientRect().top - log.current.getBoundingClientRect().top;
    log.current.scrollTop -= Math.max(0, rowsOver(newest.current, log.current) - over);
    look();
  }, [look, toEnd]);

  /**
   * Goes to what `find` finds, then calls `then`. A turn that was opened for it isn't drawn yet, and the log goes to its
   * own place in the frame it is shown in, so this comes a frame later. Returns what calls it off.
   */
  const goTo = useCallback(
    (find: () => Element | null | undefined, then: () => void) => {
      let frame = requestAnimationFrame(() => {
        uncoverChat();
        frame = requestAnimationFrame(() => {
          settled();
          find()?.scrollIntoView({ block: "center" });
          // The browser tells of it a frame later, and until then the log follows its end when anything is drawn again.
          look();
          then();
        });
      });
      return () => cancelAnimationFrame(frame);
    },
    [look, settled],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: new output or cards move the bottom.
  useEffect(() => {
    if (follows && !holds && pinned.current) follow();
  }, [messages, cards, working, holds]);

  // What stands under the log (a queued message, a growing message box) takes its height from the log's bottom. A
  // session you switch away from is hidden, so its log has no height until you come back.
  useEffect(() => {
    if (!follows) return;
    /** What the log had when it was hidden, as it may be already; null while it shows. */
    let left: readonly unknown[] | null = log.current?.clientHeight === 0 ? now.current.messages : null;
    // A coordinator's next step or a diagram is drawn after the messages are. What you open yourself grows too, and that
    // stays where you pressed, so this ends with your first press. Landing's own scroll is told of a frame later, when
    // more may stand under it, so `pinned` can't say here whether you are at the end.
    const settle = () => {
      settled();
      settling.current = new ResizeObserver(() => {
        if (now.current.holds) return;
        pinned.current = true;
        toEnd();
      });
      for (const row of [newest.current, end.current?.previousElementSibling]) if (row) settling.current.observe(row);
    };
    const land = () => {
      if (now.current.holds) return;
      pinned.current = true;
      toEnd();
      settle();
    };
    const stay = () => {
      if (pinned.current && !now.current.holds) toEnd();
      else goOn();
    };
    const resized = new ResizeObserver(() => {
      if (log.current?.clientHeight === 0) {
        left ??= now.current.messages;
        return;
      }
      if (log.current) measureAnew(log.current);
      // Scrolled up behind one of the session's own tabs, or a maximized stage, you go on where you were, unless
      // something has happened since.
      if (left && (pinned.current || left !== now.current.messages)) land();
      else stay();
      left = null;
    });
    if (log.current) resized.observe(log.current);
    if (inView) land();
    const presses = ["pointerdown", "keydown"] as const;
    for (const press of presses) window.addEventListener(press, settled, { capture: true, passive: true });
    // Texts whose height was a guess are measured as you begin to scroll (far-replies.ts), which moves the log's end
    // down. Beside where the end was, a scroll up from there looks like growth, and you would be taken back.
    const chat = log.current;
    const onWheel = ({ deltaY }: WheelEvent) => {
      if (chat && settling.current && deltaY < 0) endedAt.current = chat.scrollHeight - chat.clientHeight;
    };
    chat?.addEventListener("wheel", onWheel, { passive: true });
    return () => {
      resized.disconnect();
      settled();
      chat?.removeEventListener("wheel", onWheel);
      for (const press of presses) window.removeEventListener(press, settled, { capture: true });
    };
  }, [follows, inView, toEnd, settled, goOn]);

  const was = useRef(news);
  useLayoutEffect(() => {
    if (was.current === news) return;
    was.current = news;
    // One that came in the frame the log is about to follow isn't missed.
    const follows = following.current?.more === true && !now.current.holds;
    setMissed(news !== null && !follows && isBelow(newest.current, log.current));
  }, [news]);

  return {
    log,
    end,
    newest,
    pinned: pinned as RefObject<boolean>,
    missed,
    onScroll: onScrolled,
    onScrollEnd,
    look,
    grows,
    jump,
    goTo,
  };
}
