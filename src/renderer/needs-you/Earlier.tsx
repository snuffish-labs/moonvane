import { type RefObject, useCallback, useContext, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type Outcome, oneLine, type PastAsk } from "../../shared/cards.js";
import { ageOf } from "../clock.js";
import { Finding } from "../find/unfold.js";
import { useNear } from "../review/near.js";
import { RowLines } from "./RowLines.js";

/** An outcome in words, as the row says it. */
const OUTCOME: Record<Outcome, string> = {
  answered: "Answered",
  approved: "Approved",
  denied: "Denied",
  dismissed: "Dismissed",
  expired: "Expired",
};

interface EarlierProps {
  /** The asks that left the queue and fit the filter, newest first. */
  asks: readonly PastAsk[];
  /** Opens the Claude Code session an ask came from, as History's Reopen does. */
  onReopen: (claudeSession: string) => void;
  now: number;
}

/** How many rows are drawn at first, and with each stretch you scroll: more than a window has room for. */
const STRETCH = 60;

/** The end of the rows drawn so far, which asks for more as you come near it. */
function More({ onMore }: { onMore: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  const near = useNear(end, ".kd-needs-list");
  useEffect(() => {
    if (near) onMore();
  }, [near, onMore]);
  return <div ref={end} />;
}

/**
 * How many of the Earlier rows are drawn: a stretch, and one more each time you scroll near their end. All of them once
 * find looks through the view, or a key moves among them, since both only know the rows in the page.
 */
function useDrawn(list: RefObject<HTMLElement | null>): [number, () => void] {
  const [count, setCount] = useState(STRETCH);
  const finding = useContext(Finding);
  // They stay when find closes, or what it scrolled to would go.
  if (finding && count !== Number.POSITIVE_INFINITY) setCount(Number.POSITIVE_INFINITY);
  useEffect(() => {
    // Before the window's own keys, which look for the row to go to. From the view around the list they go into it too.
    const onKey = ({ target }: KeyboardEvent) => {
      const at = list.current;
      if (at && target instanceof Node && (at.contains(target) || target.contains(at)))
        flushSync(() => setCount(Number.POSITIVE_INFINITY));
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [list]);
  return [count, useCallback(() => setCount((was) => was + STRETCH), [])];
}

/**
 * Needs you's Earlier list (issue 518): each question, approval and screen that left the queue, how it left and when,
 * newest first. A row opens its session; j/k, gg and G walk the rows once focus is in the list.
 */
export function Earlier({ asks, onReopen, now }: EarlierProps) {
  const list = useRef<HTMLDivElement>(null);
  const [drawn, onMore] = useDrawn(list);
  if (asks.length === 0) return null;
  return (
    <section className="kd-needs-group" aria-label="Earlier">
      <h2 className="kd-needs-group-title">
        Earlier <span>{asks.length}</span>
      </h2>
      <div ref={list} className="kd-needs-group" data-nav-list=".kd-needs-row">
        {asks.slice(0, drawn).map((a) => {
          const { claudeSession } = a;
          return (
            <button
              key={`${a.id}-${a.at}`}
              type="button"
              className="kd-needs-row kd-needs-past"
              disabled={claudeSession === null}
              // The columns cut long text short; the whole of it shows on hover.
              title={`${a.command ?? a.asked} · ${OUTCOME[a.outcome]}${a.said ? `: ${a.said}` : ""} · ${a.sessionName}${
                claudeSession === null ? " · Its session ended before it had a conversation to open" : ""
              }`}
              onClick={() => claudeSession !== null && onReopen(claudeSession)}
            >
              <RowLines
                title={a.command ? oneLine(a.command) : a.asked}
                age={ageOf(Math.max(0, now - a.at))}
                words={`${OUTCOME[a.outcome]}${a.said ? `: ${a.said}` : ""} · ${a.sessionName}`}
              />
            </button>
          );
        })}
        {drawn < asks.length && <More key={drawn} onMore={onMore} />}
      </div>
    </section>
  );
}
