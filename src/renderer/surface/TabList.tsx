import type { KeyboardEvent } from "react";
import { Kbd } from "../../ui/components/Kbd.js";
import "./tabs.css";

/** The app's tab list: the arrows, Home and End go between the tabs and show each, a click too. */
export function TabList<T extends string>(props: {
  label: string;
  items: readonly T[];
  /** None of `items` when no tab is shown. */
  shown: string;
  onShow: (item: T) => void;
  variant?: "pills" | "underline";
  kbd?: string;
  attrs?: Record<`data-${string}`, string | undefined>;
}) {
  const { label, items, shown, onShow, variant, kbd, attrs } = props;
  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    const tabs = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
    const at = tabs.findIndex((tab) => tab === e.target);
    const last = tabs.length - 1;
    const next = { ArrowLeft: at > 0 ? at - 1 : last, ArrowRight: at < last ? at + 1 : 0, Home: 0, End: last }[e.key];
    const item = next === undefined ? undefined : items[next];
    if (next === undefined || item === undefined || e.metaKey || e.ctrlKey || e.altKey) return;
    e.preventDefault();
    tabs[next]?.focus();
    onShow(item);
  };
  return (
    <div
      className="kd-surf-tabs"
      data-variant={variant === "underline" ? "underline" : undefined}
      role="tablist"
      aria-label={label}
      onKeyDown={onKeyDown}
      {...attrs}
    >
      {items.map((item) => (
        <button
          key={item}
          type="button"
          role="tab"
          aria-selected={shown === item}
          // The arrows go between them, so Tab stops at the one shown, or at each when none is.
          tabIndex={shown === item || !items.some((one) => one === shown) ? 0 : -1}
          className="kd-surf-tab"
          onClick={() => onShow(item)}
        >
          {item}
        </button>
      ))}
      {kbd && <Kbd keys={kbd} />}
    </div>
  );
}
