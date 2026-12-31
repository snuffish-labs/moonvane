// What every review has around its diffs: the file list beside them, which its key hides and a narrow review opens
// over them, Unified or Split in the header, and the keys that go down the changes and to the list's filter.

import type { FileDiff } from "@moonvane/core";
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
import type { KeyHint } from "../../ui/components/KeysFooter.js";
import { actOf, type Chips, isKey, useKeys } from "../bound-keys.js";
import { FIELDS, typing } from "../keys.js";
import type { useDiffs } from "./Diffs.js";
import { isGenerated } from "./generated.js";
import { ReviewBody } from "./panels.js";
import { isViewed, type Viewed } from "./viewed.js";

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
export function useRoom(root: RefObject<HTMLElement | null>, onCross: (to: Room, at: Element | null) => void) {
  const [room, setRoom] = useState(() => roomOf(null));
  const [small, setSmall] = useState(() => roomOf(null) === "narrow");
  const latest = useRef({ room, onCross });
  latest.current = { room, onCross };
  // What had the focus, and the name of the field it was: once that is gone, nothing tells whether you wrote in it.
  const held = useRef<{ at: Element; field: string | null } | null>(null);
  // Before the first paint, so a review in a pane doesn't show wide first.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      // A session that isn't shown has no width: it keeps the layout it had.
      if (el.offsetWidth === 0) return;
      const next = roomOf(el.offsetWidth);
      if (next !== latest.current.room) {
        const at = el.contains(document.activeElement) ? document.activeElement : null;
        held.current = at && { at, field: typing(at) ? at.getAttribute("aria-label") : null };
        latest.current.onCross(next, at);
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
    if (!was || was.at.isConnected) return;
    const boxes = [...(root.current?.querySelectorAll<HTMLElement>(FIELDS) ?? [])];
    const again = was.field !== null && boxes.find((b) => b.getAttribute("aria-label") === was.field);
    (again || root.current)?.focus({ preventScroll: true });
  }, [root, room]);
  return { room, small };
}

/** Esc closes what is open over the diffs, not the review behind it. */
export const closesOnEsc = (onClose: () => void) => (e: KeyboardEvent) => {
  if (e.key !== "Escape") return;
  e.preventDefault();
  e.stopPropagation();
  onClose();
};

/** The bar above the diffs: how many files you have viewed, then Files and Ask. */
export function NarrowBar(props: {
  narrow: boolean;
  seen: number;
  files: number;
  onFiles: () => void;
  /** Opens Ask Claude; undefined where there is no session to ask. */
  onAsk?: (() => void) | undefined;
}) {
  const chips = useKeys();
  if (!props.narrow) return null;
  return (
    <div className="kd-review-narrow-bar">
      <span className="kd-review-narrow-count">
        {props.seen} of {props.files} files viewed
      </span>
      <Button variant="secondary" onClick={props.onFiles}>
        Files
      </Button>
      {props.onAsk && (
        <Button variant="secondary" kbd={chips("pull.ask")} onClick={props.onAsk}>
          Ask
        </Button>
      )}
    </div>
  );
}

/** The file list: beside the diffs unless its key hid it, or over them while open in a narrow review. */
export function ListSlot(props: {
  narrow: boolean;
  open: boolean;
  /** Its key hid it beside the diffs; a narrow review's Files opens it instead. */
  hidden: boolean;
  onClose: () => void;
  onLeave: () => void;
  children: ReactNode;
}) {
  if (!props.narrow) return props.hidden ? null : props.children;
  if (!props.open) return null;
  return (
    <ListOver onClose={props.onClose} onLeave={props.onLeave}>
      {props.children}
    </ListOver>
  );
}

/**
 * The file list over the diffs, until a file is picked, Esc (`onClose`) or the focus goes elsewhere (`onLeave`). It
 * takes the focus, on its first stop for Tab, so Esc closes it rather than the review.
 */
function ListOver(props: { onClose: () => void; onLeave: () => void; children: ReactNode }) {
  const { onClose, onLeave, children } = props;
  const over = useRef<HTMLElement>(null);
  useEffect(() => {
    // The filter keeps the focus it was given as the panel opened.
    if (over.current?.contains(document.activeElement)) return;
    const first = over.current?.querySelector<HTMLElement>(
      'button:not([tabindex="-1"], .kd-help-mark), [tabindex="0"]',
    );
    first?.focus({ preventScroll: true });
  }, []);
  return (
    <section
      ref={over}
      className="kd-review-list-over"
      aria-label="Pick a file"
      onKeyDown={closesOnEsc(onClose)}
      // The box of its ? stands in the page itself.
      onBlur={(e) =>
        !e.currentTarget.contains(e.relatedTarget) && !e.relatedTarget?.closest(".kd-help-box") && onLeave()
      }
    >
      {children}
    </section>
  );
}

/** Unified or Split, in a review's header. */
export const LayoutPick = ({ split, onSplit }: { split: boolean; onSplit: (split: boolean) => void }) => (
  <fieldset className="kd-review-scopes">
    <legend className="kd-sr-only">Layout</legend>
    {([false, true] as const).map((on) => (
      <button
        key={String(on)}
        type="button"
        aria-pressed={split === on}
        className="kd-review-scope"
        onClick={() => onSplit(on)}
      >
        {on ? "Split" : "Unified"}
      </button>
    ))}
  </fieldset>
);

/** J K move between hunks, [ ] between files: the cursor goes to the next one in the diffs, which scroll to it. */
const WALK: Record<string, { to: "change" | "file"; step: 1 | -1 }> = {
  j: { to: "change", step: 1 },
  k: { to: "change", step: -1 },
  "]": { to: "file", step: 1 },
  "[": { to: "file", step: -1 },
};

const SHELL_KEYS = { "review.tree": "list", "review.filter": "filter", "review.viewed": "viewed" } as const;

/** What a key does in a review; one typed in a box is the box's, but for the filter's other key. */
function keyOf(e: KeyboardEvent, mac: boolean): "list" | "filter" | "viewed" | (typeof WALK)[string] | null {
  if (isKey(e.nativeEvent, "review.filterToo", mac)) return "filter";
  if (typing(e.target)) return null;
  const act = actOf(e.nativeEvent, SHELL_KEYS, mac);
  if (act) return act;
  const walk = WALK[e.key];
  // Some layouts type [ and ] with ⌥.
  if (!walk || e.metaKey || e.ctrlKey || e.shiftKey || (e.altKey && walk.to !== "file")) return null;
  return walk;
}

/** The keys above, as a review's foot lists them. */
export const shellKeys = (chips: Chips, filters = "filter files"): readonly KeyHint[] => [
  [["J", "K"], "hunk"],
  [["[", "]"], "file"],
  [[chips("review.viewed")], "viewed"],
  [[chips("review.filter")], filters],
  [[chips("review.tree")], "file list"],
];

/**
 * The file list and the keys of a review without chapters: a session's, a cloud session's and your own pull request's.
 * `onKey` says whether it took the key.
 */
export function useShell(
  root: RefObject<HTMLElement | null>,
  diffs: ReturnType<typeof useDiffs>,
  onToggleViewed: (at: Element) => void,
  mac: boolean,
  /** Told before the filter is asked for, whose list zen mode hides. */
  onFilter?: () => void,
) {
  const filter = useRef<HTMLInputElement>(null);
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState(false);
  const { room, small } = useRoom(root, (to, at) =>
    setOpen(to === "narrow" && at?.closest(".kd-review-filter") != null),
  );
  const narrow = room === "narrow";
  // The list has to be drawn before its filter can take the focus.
  const [toFilter, setToFilter] = useState(false);
  useEffect(() => {
    if (!toFilter) return;
    filter.current?.focus();
    setToFilter(false);
  }, [toFilter]);
  const toggleList = () => {
    if (narrow) setOpen(!open);
    else setHidden(!hidden);
    // Hiding the list unmounts what had the focus in it, and the review's keys go with it.
    if (narrow ? open : !hidden) diffs.refocus();
  };
  const onKey = (e: KeyboardEvent): boolean => {
    const key = keyOf(e, mac);
    if (!key) return false;
    e.preventDefault();
    if (key === "list") toggleList();
    else if (key === "viewed") onToggleViewed(e.target as Element);
    else if (key === "filter") {
      onFilter?.();
      if (narrow) setOpen(true);
      else setHidden(false);
      setToFilter(true);
    } else diffs.move(key.to, key.step, false);
    return true;
  };
  return { filter, narrow, cramped: room !== "wide", small, hidden, open, setOpen, onKey };
}

/** How many files of a review you viewed, of all there are to read: generated ones don't count (decision 0037). */
export function viewedOf(files: readonly FileDiff[], viewed: Viewed) {
  const toReview = files.filter((f) => !isGenerated(f));
  return { seen: toReview.filter((f) => isViewed(viewed, f)).length, all: toReview.length };
}

/** The diffs with the file list of `useShell` beside them, or over them from a bar while the review is narrow. */
export function ShellBody(props: {
  shell: ReturnType<typeof useShell>;
  of: ReturnType<typeof useDiffs>;
  list: ReactNode;
  /** Zen mode shows the diffs alone. */
  alone?: boolean;
  children: ReactNode;
}) {
  const { shell, of, list, alone = false, children } = props;
  const { narrow, hidden, open, setOpen } = shell;
  const { seen, all } = viewedOf(
    of.files.filter((f) => !f.unchanged),
    of.viewed,
  );
  return (
    <ReviewBody
      files={
        <ListSlot
          narrow={narrow}
          open={open}
          hidden={hidden}
          onClose={() => {
            setOpen(false);
            of.refocus();
          }}
          onLeave={() => setOpen(false)}
        >
          {!alone && list}
        </ListSlot>
      }
      filesShown={!narrow && !hidden && !alone}
      rail={null}
      railShown={false}
    >
      <NarrowBar narrow={narrow && !alone} seen={seen} files={all} onFiles={() => setOpen(true)} />
      {children}
    </ReviewBody>
  );
}
