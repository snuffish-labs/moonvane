import { useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { useKeys } from "../bound-keys.js";
import type { AskAct } from "./ask-lines.js";
import { type Spot, wholeLines } from "./comments.js";
import { selectedRange } from "./range.js";

type Place = { left: number; top: number };

/**
 * Where the button goes in `diffs`, whose scroll it follows: under the last line of the selection in sight, from where
 * its code ends. None while the selection is out of sight.
 */
function placeOf(diffs: HTMLElement, button: { width: number; height: number }): Place | null {
  const pane = diffs.getBoundingClientRect();
  // The header and the sticky scroll line under it take less than three of the button.
  const top = pane.top + button.height * 3;
  const seen = [...(window.getSelection()?.getRangeAt(0).getClientRects() ?? [])].filter(
    (r) => r.width > 0 && r.bottom >= top && r.top <= pane.bottom,
  );
  const last = seen.at(-1);
  if (!last) return null;
  const y = Math.min(last.bottom, pane.bottom - button.height);
  const left = Math.max(0, Math.min(last.right - pane.left, diffs.clientWidth - button.width));
  return { left, top: y - pane.top + diffs.scrollTop };
}

/**
 * Comment, and Ask where there is a session to ask, beside the code selected in the diffs they stand in, once the mouse
 * lets the selection go (RX20, AQ4).
 */
export function SelectionComment(props: { onWrite: (spot: Spot) => void; ask?: AskAct | undefined }) {
  const { onWrite, ask } = props;
  const chips = useKeys();
  const host = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  const shown = place !== null;
  const pressed = useRef(false);
  const look = () => {
    const el = host.current;
    const diffs = el?.closest<HTMLElement>(".kd-review-diffs");
    if (!el || !diffs) return;
    setPlace(!pressed.current && selectedRange(diffs) ? placeOf(diffs, el.getBoundingClientRect()) : null);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: `look` only reads refs and the page.
  useEffect(() => {
    const down = (e: MouseEvent) => {
      // A press on the button itself keeps the selection, and the button.
      if (e.button === 0 && !host.current?.contains(e.target as Node)) pressed.current = true;
    };
    const up = () => {
      pressed.current = false;
      look();
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("mouseup", up);
    document.addEventListener("selectionchange", look);
    // Captured: an unwrapped file scrolls its lines sideways in its own box.
    document.addEventListener("scroll", look, { capture: true, passive: true });
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("mouseup", up);
      document.removeEventListener("selectionchange", look);
      document.removeEventListener("scroll", look, { capture: true });
    };
  }, []);
  // What moves the code under the button: the pane's width, W, or a file above folding or growing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `look` only reads refs and the page.
  useEffect(() => {
    const diffs = host.current?.closest(".kd-review-diffs");
    if (!shown || !diffs) return;
    const sizes = new ResizeObserver(look);
    for (const el of [diffs, ...diffs.children]) if (el !== host.current) sizes.observe(el);
    return () => sizes.disconnect();
  }, [shown]);
  const take = (act: (spot: Spot) => void) => () => {
    const diffs = host.current?.closest<HTMLElement>(".kd-review-diffs");
    const selected = diffs && selectedRange(diffs);
    if (!selected) return;
    window.getSelection()?.removeAllRanges();
    setPlace(null);
    act(selected);
  };
  return (
    // Laid out unseen while nothing is selected, so its size is known when it is placed.
    <div ref={host} className="kd-review-selection" style={place ?? { top: 0, left: 0, visibility: "hidden" }}>
      <Button
        variant="secondary"
        kbd={chips("review.comment")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={take(onWrite)}
      >
        Comment
      </Button>
      {ask && (
        <Button
          variant="secondary"
          kbd={chips(ask.key)}
          onMouseDown={(e) => e.preventDefault()}
          // A question is about lines, which Claude is given whole.
          onClick={take((spot) => ask.open(wholeLines(spot)))}
        >
          Ask
        </Button>
      )}
    </div>
  );
}
