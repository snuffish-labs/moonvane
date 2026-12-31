import { type RefObject, useCallback, useContext, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type Outcome, oneLine, type PastAsk } from "../../shared/cards.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { ageOf } from "../clock.js";
import { Finding } from "../find/unfold.js";
import { HelpMark } from "../help/HelpMark.js";
import { clicks } from "../list/clicks.js";
import { useNear } from "../review/near.js";
import { pastTitle, UNOPENED } from "./Past.js";
import { pastName } from "./place.js";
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
  /** The one that stands open beside the list. */
  open: PastAsk | undefined;
  /** Shows an ask beside the list. */
  onShow: (ask: PastAsk) => void;
  /** Shows it, for you to go on there. */
  onPick: (ask: PastAsk) => void;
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
 * newest first. One click shows a row's ask beside the list, a double-click or ↵ opens its session, and gg and G go to
 * its ends once focus is in the list.
 */
export function Earlier({ asks, open, onShow, onPick, onReopen, now }: EarlierProps) {
  const list = useRef<HTMLDivElement>(null);
  const [drawn, onMore] = useDrawn(list);
  if (asks.length === 0) return null;
  // The open one is in the page, also when you come back to it far down.
  const last = Math.max(drawn, open ? asks.indexOf(open) + 1 : 0);
  return (
    <section className="kd-needs-group" aria-label="Earlier">
      <h2 className="kd-needs-group-title">
        Earlier <span>{asks.length}</span>
        <HelpMark part="needs-you.earlier" />
      </h2>
      <div ref={list} className="kd-needs-group" data-nav-list=".kd-needs-row">
        {asks.slice(0, last).map((a) => {
          const { claudeSession } = a;
          const pick = () => onPick(a);
          const reopen = () => (claudeSession === null ? pick() : onReopen(claudeSession));
          return (
            <ContextMenu
              key={pastName(a)}
              className="kd-needs-menu"
              top={{ kind: "none", label: pastTitle(a) }}
              groups={[
                [
                  { label: "Open", onSelect: pick },
                  { label: "Open session", disabled: claudeSession === null, onSelect: reopen },
                ],
              ]}
            >
              <button
                id={`kd-needs-${pastName(a)}`}
                type="button"
                className="kd-needs-row kd-needs-past"
                aria-current={a === open || undefined}
                // The columns cut long text short; the whole of it shows on hover.
                title={`${a.command ?? a.asked} · ${OUTCOME[a.outcome]}${a.said ? `: ${a.said}` : ""} · ${a.sessionName}${
                  claudeSession === null ? ` · ${UNOPENED}` : ""
                }`}
                {...clicks(reopen, pick)}
                // The keys that go from row to row show each one, as J and K do.
                onFocus={(e) => e.currentTarget.matches(":focus-visible") && onShow(a)}
              >
                <RowLines
                  title={a.command ? oneLine(a.command) : a.asked}
                  age={ageOf(Math.max(0, now - a.at))}
                  words={`${OUTCOME[a.outcome]}${a.said ? `: ${a.said}` : ""} · ${a.sessionName}`}
                />
              </button>
            </ContextMenu>
          );
        })}
        {last < asks.length && <More key={drawn} onMore={onMore} />}
      </div>
    </section>
  );
}
