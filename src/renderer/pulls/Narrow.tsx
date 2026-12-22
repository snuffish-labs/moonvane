// The review below 960px, or in a narrow pane (board F-Narrow-pr): one column. The walkthrough opens over the diffs from
// a bar above them, and Ask Claude opens as a sheet at the bottom.

import {
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { isMac, modKey } from "../keys.js";

type Room = "wide" | "cramped" | "narrow";

/**
 * How much room the review has. Narrow: one column, in a window below 960px or a pane narrower than a 960px window
 * leaves beside the sidebar. Cramped: too little for the context rail beside the tree and the diffs, likewise at 1280px.
 */
function roomOf(width: number | null): Room {
  const below = (screen: number, review: number) =>
    window.matchMedia(`(max-width: ${screen - 1}px)`).matches || (width !== null && width < review);
  if (below(960, 720)) return "narrow";
  return below(1280, 1040) ? "cramped" : "wide";
}

/** The review's room, kept current as the window or its pane is resized. */
function useRoom(root: RefObject<HTMLElement | null>): Room {
  const [room, setRoom] = useState(() => roomOf(null));
  // Before the first paint, so a review in a pane doesn't show wide first.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    // A session that isn't shown has no width: it keeps the layout it had.
    const measure = () => el.offsetWidth > 0 && setRoom(roomOf(el.offsetWidth));
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  }, [root]);
  return room;
}

/**
 * The review's narrow state: whether it has room for one column only, the walkthrough and Ask Claude open over the
 * diffs, and ⌘L, which then opens Ask Claude's sheet before `focusAsk` puts the focus in its box.
 */
export function useNarrowReview(root: RefObject<HTMLElement | null>, focusAsk: () => void) {
  const room = useRoom(root);
  const narrow = room === "narrow";
  const [walkOpen, setWalkOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  // The thread the sheet shows, by id: Show in Files picks it; null, the first.
  const [sheet, setSheet] = useState<number | null>(null);
  return {
    narrow,
    /** Too little room for the context rail beside the diffs. */
    cramped: room !== "wide",
    walkOpen,
    setWalkOpen,
    askOpen,
    setAskOpen,
    sheet,
    setSheet,
    ask: () => {
      setAskOpen(narrow);
      focusAsk();
    },
    /** The threads drawn under their lines: none while narrow, when they sit in the sheet instead. */
    inline: <T,>(threads: T[]): T[] => (narrow ? [] : threads),
    /** What shows beside the diffs only while the review isn't narrow. */
    wide: (node: ReactNode): ReactNode => (narrow ? null : node),
  };
}

/** Esc closes what is open over the diffs, not the review behind it. */
const closesOnEsc = (onClose: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Escape") return;
  e.preventDefault();
  e.stopPropagation();
  onClose();
};

/** The bar above the diffs: how many files you have viewed, then Files and Ask (⌘L). */
export function NarrowBar(props: {
  narrow: boolean;
  seen: number;
  files: number;
  onFiles: () => void;
  onAsk: () => void;
  mac?: boolean;
}) {
  if (!props.narrow) return null;
  const mac = props.mac ?? isMac();
  return (
    <div className="kd-pull-narrow-bar">
      <span className="kd-pull-narrow-count">
        {props.seen} of {props.files} files viewed
      </span>
      <Button variant="secondary" onClick={props.onFiles}>
        Files
      </Button>
      <Button variant="secondary" kbd={modKey(mac, "L")} onClick={props.onAsk}>
        Ask
      </Button>
    </div>
  );
}

/** The walkthrough: beside the diffs unless ⌘B hid it, or over them while open in a narrow review. */
export function WalkSlot(props: {
  narrow: boolean;
  open: boolean;
  /** ⌘B hid it beside the diffs; a narrow review's Files opens it instead. */
  hidden: boolean;
  onClose: () => void;
  onLeave: () => void;
  children: ReactNode;
}) {
  if (!props.narrow) return props.hidden ? null : props.children;
  if (!props.open) return null;
  return (
    <WalkOver onClose={props.onClose} onLeave={props.onLeave}>
      {props.children}
    </WalkOver>
  );
}

/**
 * The walkthrough over the diffs, until a file is picked, Esc (`onClose`) or the focus goes elsewhere (`onLeave`). It
 * takes the focus, so Esc closes it rather than the review.
 */
function WalkOver(props: { onClose: () => void; onLeave: () => void; children: ReactNode }) {
  const { onClose, onLeave, children } = props;
  const over = useRef<HTMLElement>(null);
  useEffect(() => over.current?.querySelector<HTMLElement>("button")?.focus(), []);
  return (
    <section
      ref={over}
      className="kd-pull-walk-over"
      aria-label="Pick a file"
      onKeyDown={closesOnEsc(onClose)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && onLeave()}
    >
      {children}
    </section>
  );
}

/** Ask Claude in a narrow review: a sheet under the diffs, while open. Esc closes it from its box too, which keeps keys. */
export function AskSheet(props: { narrow: boolean; open: boolean; onClose: () => void; children: ReactNode }) {
  const { onClose, children } = props;
  if (!props.narrow || !props.open) return null;
  return (
    <section
      className="kd-pull-sheet kd-pull-ask-sheet"
      aria-label="Ask Claude about this PR"
      onKeyDownCapture={closesOnEsc(onClose)}
    >
      <header className="kd-pull-sheet-head">
        <b>Ask Claude about this PR</b>
        <Button variant="quiet" kbd="Esc" onClick={onClose}>
          Close
        </Button>
      </header>
      {children}
    </section>
  );
}
