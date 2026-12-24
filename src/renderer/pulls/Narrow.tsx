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
import { isMac, modKey, typing } from "../keys.js";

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

/**
 * The review's room, and whether the window itself is below 960px, kept current as the window or its pane is resized.
 * `onCross` hears that the room is about to change, with what has the focus in the review. The parts it
 * takes away are drawn again elsewhere or not at all, so the focus goes to the same box in its new place, else the review.
 */
function useRoom(root: RefObject<HTMLElement | null>, onCross: (to: Room, at: Element | null) => void) {
  const [room, setRoom] = useState(() => roomOf(null));
  const [small, setSmall] = useState(() => roomOf(null) === "narrow");
  const latest = useRef({ room, onCross });
  latest.current = { room, onCross };
  const held = useRef<Element | null>(null);
  // Before the first paint, so a review in a pane doesn't show wide first.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      // A session that isn't shown has no width: it keeps the layout it had.
      if (el.offsetWidth === 0) return;
      const next = roomOf(el.offsetWidth);
      if (next !== latest.current.room) {
        held.current = el.contains(document.activeElement) ? document.activeElement : null;
        latest.current.onCross(next, held.current);
      }
      setRoom(next);
      setSmall(roomOf(null) === "narrow");
    };
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    return () => resized.disconnect();
  }, [root]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `room` is what took the focused part away.
  useLayoutEffect(() => {
    const was = held.current;
    held.current = null;
    if (!was || was.isConnected) return;
    const boxes = [...(root.current?.querySelectorAll<HTMLElement>("input, textarea") ?? [])];
    const again = typing(was) && boxes.find((b) => b.getAttribute("aria-label") === was.getAttribute("aria-label"));
    (again || root.current)?.focus({ preventScroll: true });
  }, [root, room]);
  return { room, small };
}

/**
 * The review's narrow state: whether it has room for one column only, the walkthrough and Ask Claude open over the
 * diffs, and ⌘L, which then opens Ask Claude's sheet before `focusAsk` puts the focus in its box. What is being written
 * (`asking`, a question; `replying`, the thread a reply is for) opens its sheet when the review turns narrow.
 */
export function useNarrowReview(
  root: RefObject<HTMLElement | null>,
  focusAsk: () => void,
  written: { asking: boolean; replying: number | null },
) {
  const [walkOpen, setWalkOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  // The thread the sheet shows, by id: Show in Files picks it; null, the first.
  const [sheet, setSheet] = useState<number | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const { room, small } = useRoom(root, (to, at) => {
    // Leaving zen for / can turn a pane narrow: the list stays open for what is typed in its filter.
    setWalkOpen(to === "narrow" && at?.closest(".kd-review-filter") != null);
    // Once open, the sheet stays so for when the rail goes.
    const asking = written.asking || at?.closest(".kd-ask") != null;
    setAskOpen((was) => was || (asking && to !== "wide"));
    if (to !== "narrow" || written.replying === null) return;
    setSheet(written.replying);
    setSheetOpen(true);
  });
  const narrow = room === "narrow";
  return {
    room,
    narrow,
    /** The window itself is below 960px, whatever the pane. */
    small,
    /** Too little room for the context rail beside the diffs. */
    cramped: room !== "wide",
    walkOpen,
    setWalkOpen,
    askOpen,
    setAskOpen,
    sheet,
    setSheet,
    sheetOpen,
    setSheetOpen,
    /** `beside`: Ask Claude has a place beside the diffs, so no sheet opens. */
    ask: (beside: boolean) => {
      setAskOpen(!beside);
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
  /** Opens Ask Claude; undefined without a session to ask. */
  onAsk: (() => void) | undefined;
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
      {props.onAsk && (
        <Button variant="secondary" kbd={modKey(mac, "L")} onClick={props.onAsk}>
          Ask
        </Button>
      )}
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
 * takes the focus, on its first stop for Tab, so Esc closes it rather than the review.
 */
function WalkOver(props: { onClose: () => void; onLeave: () => void; children: ReactNode }) {
  const { onClose, onLeave, children } = props;
  const over = useRef<HTMLElement>(null);
  useEffect(() => {
    // The filter keeps the focus it was given as the panel opened.
    if (over.current?.contains(document.activeElement)) return;
    const first = over.current?.querySelector<HTMLElement>('button:not([tabindex="-1"]), [tabindex="0"]');
    first?.focus({ preventScroll: true });
  }, []);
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

/** Ask Claude without a place beside the diffs: a sheet under them, while open. Esc closes it from its box too, which keeps keys. */
export function AskSheet(props: { open: boolean; onClose: () => void; children: ReactNode }) {
  const { onClose, children } = props;
  if (!props.open) return null;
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
