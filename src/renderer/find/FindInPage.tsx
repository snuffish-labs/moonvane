import { type RefObject, useDeferredValue, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { FindBox } from "./FindBox.js";
import { useFindKey } from "./find-key.js";
import { markFound } from "./marks.js";
import { bring, type Found, findIn, firstInSight, live, settle, unreadIn } from "./page-text.js";
import { leftOutOf } from "./query.js";
import { unfoldAround } from "./unfold.js";

/** How long a changing pane rests between two looks through it, in ms: a long chat takes tens of them. */
const REST = 250;

/** How many folds can stand in each other: a step in a turn, and one in that. */
const DEEPEST = 3;

const NOTHING: Found & { unread: string[] } = { matches: [], gists: [], unread: [] };

/** Where a match starts. Claude's next words replace the text they go on from, which sends the range in it to its start. */
type Place = { match: Range; text: Node; at: number };
const placeOf = (match: StaticRange): Place => ({
  match: live(match),
  text: match.startContainer,
  at: match.startOffset,
});
function startOf({ match, text, at }: Place): Range {
  if (!text.isConnected || at > (text.textContent ?? "").length) return match;
  const start = document.createRange();
  start.setStart(text, at);
  return start;
}

/** The first of `matches` at or after where `from` starts, going round the end to the first. */
const nextFrom = (matches: readonly StaticRange[], place: Place) => {
  const from = startOf(place);
  return Math.max(
    0,
    matches.findIndex((m) => from.comparePoint(m.startContainer, m.startOffset) >= 0),
  );
};

/**
 * ⌘F over a pane whose text is all in the page: finds in it as it stands, again each time it changes, and opens the fold
 * a match is in. While it is `open` the folds around it draw what they hold (`Finding`).
 */
export function FindInPage(props: {
  /** Holds its box too, which find leaves out. */
  pane: RefObject<HTMLElement | null>;
  open: boolean;
  onOpen: (open: boolean) => void;
}) {
  const { pane, open, onOpen } = props;
  const [query, setQuery] = useState("");
  // Finding waits while a key is being answered.
  const looked = useDeferredValue(query);
  const [found, setFound] = useState(NOTHING);
  const [at, setAt] = useState(0);
  /** The match it is at. */
  const now = useRef<Place | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const was = useRef<Element | null>(null);

  const look = (wanted: string) =>
    pane.current ? { ...findIn(pane.current, wanted), unread: unreadIn(pane.current) } : NOTHING;

  /** Goes to the match `i` of `all`, once the folds it is in are open. */
  const go = (all: typeof found, i: number, wanted: string) => {
    let shown = all;
    for (let n = 0; n < DEEPEST; n++) {
      const to = shown.matches[i];
      const around = to?.startContainer.parentElement;
      for (let el = around?.closest("details:not([open])"); el; el = el.parentElement?.closest("details:not([open])"))
        el.setAttribute("open", "");
      // Drawn at once, since the match is another range once its text is.
      if (!to || !flushSync(() => unfoldAround(live(to)))) break;
      shown = look(wanted);
    }
    const match = shown.matches[i];
    now.current = match ? placeOf(match) : null;
    setFound(shown);
    setAt(i);
    if (match && pane.current) bring(live(match), pane.current, field.current?.closest(".kd-find") ?? null);
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: once for what is typed; what it calls is new each draw.
  useEffect(() => {
    if (!open) return;
    let off = false;
    // React can't draw the folds that open while it draws this.
    queueMicrotask(() => {
      if (off) return;
      const all = look(looked);
      go(all, now.current ? nextFrom(all.matches, now.current) : firstInSight(all.matches), looked);
    });
    return () => {
      off = true;
    };
  }, [open, looked]);

  const again = () => {
    const all = look(looked);
    setFound(all);
    if (!now.current) return;
    // Its text was drawn anew: as many matches as there were are the same ones.
    const same = !now.current.text.isConnected && all.matches.length === found.matches.length;
    const i = same ? at : nextFrom(all.matches, now.current);
    const match = all.matches[i];
    if (match) now.current = placeOf(match);
    setAt(i);
  };
  const refresh = useRef(again);
  refresh.current = again;
  useEffect(() => {
    if (!open || !pane.current) return;
    let due: ReturnType<typeof setTimeout> | undefined;
    const isOwn = ({ target }: MutationRecord) =>
      (target instanceof Element ? target : target.parentElement)?.closest(".kd-find") != null;
    const changes = new MutationObserver((records) => {
      if (records.every(isOwn)) return;
      due ??= setTimeout(() => {
        due = undefined;
        refresh.current();
      }, REST);
    });
    changes.observe(pane.current, { childList: true, characterData: true, subtree: true });
    return () => {
      clearTimeout(due);
      changes.disconnect();
    };
  }, [open, pane]);

  useLayoutEffect(() => {
    if (!open) return;
    return markFound([...found.matches, ...found.gists], found.matches[at]);
  }, [open, found, at]);

  const take = () => {
    field.current?.focus();
    field.current?.select();
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: `take` only reads the field.
  useLayoutEffect(() => {
    if (open) take();
  }, [open]);
  const close = () => {
    const back = was.current;
    // Esc pressed outside the box leaves the focus there.
    if (field.current?.closest(".kd-find")?.contains(document.activeElement)) {
      const scrolls = now.current?.match.startContainer.parentElement?.closest<HTMLElement>('[tabindex="-1"]');
      if (back instanceof HTMLElement && back.isConnected && back !== document.body)
        back.focus({ preventScroll: true });
      else (scrolls ?? pane.current?.querySelector<HTMLElement>('[tabindex="-1"]'))?.focus({ preventScroll: true });
    }
    if (pane.current) settle(pane.current);
    now.current = null;
    onOpen(false);
  };
  useFindKey(pane, open, {
    onOpen: () => {
      if (!open) was.current = document.activeElement;
      onOpen(true);
      take();
    },
    onClose: close,
  });

  if (!open) return null;
  return (
    <FindBox
      field={field}
      query={query}
      onQuery={setQuery}
      at={at}
      count={found.matches.length}
      looking={looked !== query}
      leftOut={leftOutOf(found.unread)}
      onStep={(by) => {
        // ↵ can come before what was just typed is found.
        const all = looked === query ? found : look(query);
        const from = looked === query || !now.current ? at : nextFrom(all.matches, now.current);
        const count = all.matches.length;
        if (count > 0) go(all, (from + by + count) % count, query);
      }}
      onClose={close}
    />
  );
}
