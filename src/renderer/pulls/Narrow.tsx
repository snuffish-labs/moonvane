// The review below 960px (board F-Narrow-pr): one column. The walkthrough opens over the diffs from a bar above them,
// and Ask Claude opens as a sheet at the bottom.

import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { isMac, modKey } from "../keys.js";

const NARROW = "(max-width: 959px)";

/** Whether the window is below 960px, kept current as it is resized. */
export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW).matches);
  useEffect(() => {
    const query = window.matchMedia(NARROW);
    const change = () => setNarrow(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  return narrow;
}

/**
 * The review's narrow state: whether the window is narrow, the walkthrough and Ask Claude open over the diffs, and ⌘L,
 * which below 960px opens Ask Claude's sheet before `focusAsk` puts the focus in its box.
 */
export function useNarrowReview(focusAsk: () => void) {
  const narrow = useNarrow();
  const [walkOpen, setWalkOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  // The thread the sheet shows, by id: Show in Files picks it; null, the first.
  const [sheet, setSheet] = useState<number | null>(null);
  return {
    narrow,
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
    /** The threads drawn under their lines: none below 960px, where they sit in the sheet instead. */
    inline: <T,>(threads: T[]): T[] => (narrow ? [] : threads),
    /** What shows beside the diffs only while the window is wide. */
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

/** The walkthrough: beside the diffs unless ⌘B hid it, or below 960px over them while open. */
export function WalkSlot(props: {
  narrow: boolean;
  open: boolean;
  /** ⌘B hid it beside the diffs; below 960px Files opens it instead. */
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

/** Ask Claude below 960px: a sheet under the diffs, while open. Esc closes it even from its box, which keeps keys. */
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
