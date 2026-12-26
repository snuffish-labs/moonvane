// What every review has around its diffs (#1730's D3): the file list beside them, which ⌘B hides and a narrow review opens
// over them, Unified or Split in the header, and the keys that go down the changes and to the list's filter.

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
import { isMac, modKey, typing } from "../keys.js";
import type { useDiffs } from "./Diffs.js";
import { isGenerated } from "./generated.js";
import { ReviewBody } from "./panels.js";
import { isViewed } from "./viewed.js";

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

/** Esc closes what is open over the diffs, not the review behind it. */
export const closesOnEsc = (onClose: () => void) => (e: KeyboardEvent) => {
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
  /** Opens Ask Claude; undefined where there is no session to ask. */
  onAsk?: (() => void) | undefined;
  mac?: boolean;
}) {
  if (!props.narrow) return null;
  const mac = props.mac ?? isMac();
  return (
    <div className="kd-review-narrow-bar">
      <span className="kd-review-narrow-count">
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

/** The file list: beside the diffs unless ⌘B hid it, or over them while open in a narrow review. */
export function ListSlot(props: {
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
    const first = over.current?.querySelector<HTMLElement>('button:not([tabindex="-1"]), [tabindex="0"]');
    first?.focus({ preventScroll: true });
  }, []);
  return (
    <section
      ref={over}
      className="kd-review-list-over"
      aria-label="Pick a file"
      onKeyDown={closesOnEsc(onClose)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && onLeave()}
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

/** ⌘B (Ctrl+B off the Mac) hides or shows the file list. */
export const isTreeKey = (e: KeyboardEvent) =>
  e.key.toLowerCase() === "b" && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;

/** J K move between hunks, [ ] between files: the cursor goes to the next one in the diffs, which scroll to it. */
const WALK: Record<string, { to: "change" | "file"; step: 1 | -1 }> = {
  j: { to: "change", step: 1 },
  k: { to: "change", step: -1 },
  "]": { to: "file", step: 1 },
  "[": { to: "file", step: -1 },
};

/** What a key does in a review; letters typed in a box are text. */
function keyOf(e: KeyboardEvent): "list" | "filter" | "viewed" | (typeof WALK)[string] | null {
  const mod = e.metaKey || e.ctrlKey;
  if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "p") return "filter";
  if (typing(e.target)) return null;
  if (isTreeKey(e)) return "list";
  if (mod) return null;
  // Some layouts type / with ⇧, and [ and ] with ⌥.
  if (e.key === "/") return "filter";
  const walk = WALK[e.key];
  if (e.shiftKey || (e.altKey && walk?.to !== "file")) return null;
  return e.key.toLowerCase() === "v" ? "viewed" : (walk ?? null);
}

/** The keys above, as a review's foot lists them. */
export const shellKeys = (mac: boolean): readonly KeyHint[] => [
  [["J", "K"], "hunk"],
  [["[", "]"], "file"],
  [["V"], "viewed"],
  [["/"], "filter files"],
  [[modKey(mac, "B")], "file list"],
];

/**
 * The file list and the keys of a review without chapters: a session's, a cloud session's and your own pull request's.
 * `onKey` says whether it took the key.
 */
export function useShell(
  root: RefObject<HTMLElement | null>,
  diffs: ReturnType<typeof useDiffs>,
  onToggleViewed: (at: Element) => void,
) {
  const filter = useRef<HTMLInputElement>(null);
  const [hidden, setHidden] = useState(false);
  const [open, setOpen] = useState(false);
  const { room } = useRoom(root, (to, at) => setOpen(to === "narrow" && at?.closest(".kd-review-filter") != null));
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
    const key = keyOf(e);
    if (!key) return false;
    e.preventDefault();
    if (key === "list") toggleList();
    else if (key === "viewed") onToggleViewed(e.target as Element);
    else if (key === "filter") {
      if (narrow) setOpen(true);
      else setHidden(false);
      setToFilter(true);
    } else diffs.move(key.to, key.step, false);
    return true;
  };
  return { filter, narrow, hidden, open, setOpen, onKey };
}

/** The diffs with the file list of `useShell` beside them, or over them from a bar while the review is narrow. */
export function ShellBody(props: {
  shell: ReturnType<typeof useShell>;
  of: ReturnType<typeof useDiffs>;
  list: ReactNode;
  children: ReactNode;
}) {
  const { shell, of, list, children } = props;
  const { narrow, hidden, open, setOpen } = shell;
  const toReview = of.files.filter((f) => !isGenerated(f));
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
          {list}
        </ListSlot>
      }
      filesShown={!narrow && !hidden}
      rail={null}
      railShown={false}
    >
      <NarrowBar
        narrow={narrow}
        seen={toReview.filter((f) => isViewed(of.viewed, f)).length}
        files={toReview.length}
        onFiles={() => setOpen(true)}
      />
      {children}
    </ReviewBody>
  );
}
