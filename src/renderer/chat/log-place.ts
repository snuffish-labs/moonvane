// Where the chat's log is scrolled: at the bottom, following what comes, or wherever you have scrolled it.

import { useCallback, useEffect, useRef } from "react";

/** How close to the bottom, in pixels, still counts as reading the newest output. */
const PIN_SLACK = 48;

const atBottom = (log: Element) => log.scrollHeight - log.scrollTop - log.clientHeight < PIN_SLACK;

interface PlaceProps {
  /** An empty session scrolls as one, message box and all, so following the log's end would take the box out of view. */
  follows: boolean;
  messages: readonly unknown[];
  /** What else moves the bottom when it changes. */
  cards: unknown;
  working: boolean;
}

/** The log's scrolling: it follows new output while the reader is at the bottom; scrolling up unpins it. */
export function useLogPlace({ follows, messages, cards, working }: PlaceProps) {
  const log = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  const onScroll = useCallback(() => {
    if (log.current) pinned.current = atBottom(log.current);
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: new output or cards move the bottom.
  useEffect(() => {
    if (follows && pinned.current) end.current?.scrollIntoView({ block: "end" });
  }, [messages, cards, working]);

  // What stands under the log (a queued message, a growing message box) takes its height from the log's bottom.
  useEffect(() => {
    if (!follows) return;
    const resized = new ResizeObserver(() => {
      if (pinned.current) end.current?.scrollIntoView({ block: "end" });
    });
    if (log.current) resized.observe(log.current);
    return () => resized.disconnect();
  }, [follows]);

  return { log, end, pinned, onScroll };
}
