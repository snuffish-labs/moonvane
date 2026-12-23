import { useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import type { Spot } from "./comments.js";
import { selectedRange } from "./range.js";

type Place = { left: number; top: number };

/**
 * Where the button goes in `diffs`, whose scroll it follows: over the selection's first line, or under its last when
 * the first is too near the pane's top, where the file's header is.
 */
function placeOf(diffs: HTMLElement, button: { width: number; height: number }): Place {
  const rects = [...(window.getSelection()?.getRangeAt(0).getClientRects() ?? [])].filter((r) => r.width > 0);
  const pane = diffs.getBoundingClientRect();
  const [first, last] = [rects.at(0) ?? pane, rects.at(-1) ?? pane];
  // The header and the sticky scroll line under it, each no taller than two of the button.
  const over = first.top - button.height >= pane.top + button.height * 3;
  const at = over ? first : last;
  const left = Math.max(0, Math.min(at.left - pane.left, diffs.clientWidth - button.width));
  return { left, top: (over ? at.top - button.height : at.bottom) - pane.top + diffs.scrollTop };
}

/** Comment (C) beside the code selected in the diffs it stands in, once the mouse lets the selection go (RX20). */
export function SelectionComment({ onWrite }: { onWrite: (spot: Spot) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Place | null>(null);
  useEffect(() => {
    let pressed = false;
    const look = () => {
      const el = host.current;
      const diffs = el?.closest<HTMLElement>(".kd-review-diffs");
      if (el && diffs) setPlace(!pressed && selectedRange(diffs) ? placeOf(diffs, el.getBoundingClientRect()) : null);
    };
    const down = (e: MouseEvent) => {
      // A press on the button itself keeps the selection, and the button.
      if (e.button === 0 && !host.current?.contains(e.target as Node)) pressed = true;
    };
    const up = () => {
      pressed = false;
      look();
    };
    document.addEventListener("mousedown", down);
    document.addEventListener("mouseup", up);
    document.addEventListener("selectionchange", look);
    return () => {
      document.removeEventListener("mousedown", down);
      document.removeEventListener("mouseup", up);
      document.removeEventListener("selectionchange", look);
    };
  }, []);
  const write = () => {
    const diffs = host.current?.closest<HTMLElement>(".kd-review-diffs");
    const selected = diffs && selectedRange(diffs);
    if (!selected) return;
    window.getSelection()?.removeAllRanges();
    setPlace(null);
    onWrite(selected);
  };
  return (
    // Laid out unseen while nothing is selected, so its size is known when it is placed.
    <div ref={host} className="kd-review-selection" style={place ?? { top: 0, left: 0, visibility: "hidden" }}>
      <Button variant="secondary" kbd="C" onMouseDown={(e) => e.preventDefault()} onClick={write}>
        Comment
      </Button>
    </div>
  );
}
