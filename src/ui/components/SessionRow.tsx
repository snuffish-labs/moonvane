import type { KeyboardEvent } from "react";
import { Kbd } from "./Kbd.js";
import { type RingState, StatusRing } from "./StatusRing.js";

interface SessionRowProps {
  name: string;
  state: RingState;
  /** "Question", "Working", "Done"… shown with the age as "Question · 2m". */
  status: string;
  age: string;
  path: string;
  /** A plan's row (plan HO3a): its name starts with the plan strip's link icon. */
  plan?: boolean;
  /** A review session's row (RS2): its name starts with the pull request's icon, and how far it is shows whole. */
  pull?: boolean;
  /** Your own pull request's session: what it says shows whole too. */
  own?: boolean;
  selected: boolean;
  /** The row's shortcut for the first nine rows: "⌘1" on a Mac, "Ctrl1" elsewhere, packed as vc's key chips are. */
  kbd?: string;
  onSelect: () => void;
  /** A key on the row, before the window hears it: the sidebar's v, s and t. */
  onKeyDown?: (e: KeyboardEvent) => void;
}

/** A branch and its merge, before a review session's name (RS2). */
export function PullIcon() {
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="kd-session-plan">
      <circle cx="3.5" cy="3" r="1.5" />
      <circle cx="3.5" cy="11" r="1.5" />
      <circle cx="10.5" cy="11" r="1.5" />
      <path d="M3.5 4.5v5M10.5 9.5V6a1.5 1.5 0 0 0-1.5-1.5H6.5" />
    </svg>
  );
}

/** Three lines in the sidebar: name, status and age, project path. */
export function SessionRow(props: SessionRowProps) {
  const { name, state, status, age, path, plan, pull, own, selected, kbd, onSelect, onKeyDown } = props;
  return (
    <button
      type="button"
      className="kd-session"
      aria-current={selected || undefined}
      onClick={onSelect}
      onKeyDown={onKeyDown}
    >
      <StatusRing state={state} size={14} />
      <span className="kd-session-name">
        {plan && (
          <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-session-plan">
            <circle cx="3.5" cy="8" r="2" />
            <circle cx="12.5" cy="8" r="2" />
            <path d="M5.5 8h5" />
          </svg>
        )}
        {pull && <PullIcon />}
        {name}
      </span>
      {kbd && <Kbd keys={kbd} />}
      <span className="kd-session-status" data-wrap={pull || own || undefined}>
        {pull ? status : `${status} · ${age}`}
      </span>
      <span className="kd-session-path">{path}</span>
    </button>
  );
}
