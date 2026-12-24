import { type CSSProperties, type KeyboardEvent, useRef } from "react";

interface DividerProps {
  /** What it resizes, for a screen reader: "sidebar". */
  what: string;
  /** `row` stands between two things side by side, `col` between one over another. */
  dir: "row" | "col";
  /** The size it sets: the panel's pixels, or its share of a split in percent. */
  value: number;
  min: number;
  max: number;
  /** A size under `min` it goes to once it is dragged more than halfway there, or moved on from `min` with an arrow key. */
  snap?: number;
  /** How far an arrow key moves it, in `value`'s unit. */
  step: number;
  /** The side the panel it sizes is on: `before` is left or above, `after` is right or below. */
  side?: "before" | "after";
  /** How many pixels one of `value`'s units is, when that isn't one. */
  unit?: (divider: HTMLElement) => number;
  /** It moved: while it is dragged (`done` false), then where it was let go or where a key put it. */
  onResize: (value: number, done: boolean) => void;
  /** A double-click: back to the usual size. */
  onReset: () => void;
  /** Places it in its layout; the component draws only the bar. */
  className: string;
  style?: CSSProperties;
}

/** The divider beside anything you can resize (DESIGN.md › Workspace panes): dragged, moved with the arrow keys, or reset with a double-click. */
export function Divider(props: DividerProps) {
  const {
    what,
    dir,
    value,
    min,
    max,
    snap = min,
    step,
    side = "before",
    unit,
    onResize,
    onReset,
    className,
    style,
  } = props;
  const grows = side === "before" ? 1 : -1;
  const kept = (v: number) => (v < (snap + min) / 2 ? snap : Math.max(min, Math.min(max, v)));
  // A step is shorter than the way between `snap` and `min`, so a key goes all of it.
  const stepped = (by: number) => {
    if (value < min) return by > 0 ? min : snap;
    return value === min && by < 0 ? snap : Math.max(min, Math.min(max, value + by));
  };
  // Where the drag took hold, and where it last drew the panel: null until it moves, so a click changes nothing.
  const drag = useRef<{ from: number; value: number; last: number | null } | null>(null);
  const key = (e: KeyboardEvent) => {
    const [back, on] = dir === "row" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    if (e.key !== back && e.key !== on) return;
    e.preventDefault();
    onResize(stepped((e.key === on ? step : -step) * grows), true);
  };
  // Also a drag the browser cancels (no pointerup) ends where it was last drawn.
  const end = () => {
    const last = drag.current?.last ?? null;
    drag.current = null;
    if (last !== null) onResize(last, true);
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: an <hr> takes no focus or keys; a focusable separator is ARIA's splitter.
    <div
      className={`kd-divider ${className}`}
      role="separator"
      tabIndex={0}
      data-dir={dir}
      aria-orientation={dir === "row" ? "vertical" : "horizontal"}
      aria-label={`Resize ${what}. Arrow keys move it, a double-click resets it.`}
      aria-valuenow={Math.round(value)}
      aria-valuemin={Math.round(snap)}
      aria-valuemax={Math.round(max)}
      style={style}
      onKeyDown={key}
      onDoubleClick={onReset}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { from: dir === "row" ? e.clientX : e.clientY, value, last: null };
      }}
      onPointerMove={(e) => {
        if (!drag.current) return;
        const px = unit ? unit(e.currentTarget) : 1;
        // A layout with no size has no place along it.
        if (px === 0) return;
        const moved = (dir === "row" ? e.clientX : e.clientY) - drag.current.from;
        // The pointer can tremble in place under a click.
        if (moved === 0 && drag.current.last === null) return;
        drag.current.last = kept(drag.current.value + (moved / px) * grows);
        onResize(drag.current.last, false);
      }}
      onPointerUp={end}
      onLostPointerCapture={end}
    >
      <span />
    </div>
  );
}
