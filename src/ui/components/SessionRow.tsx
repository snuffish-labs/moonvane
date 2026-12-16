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
  selected: boolean;
  /** The row's shortcut for the first nine rows: "⌘1" on a Mac, "Ctrl1" elsewhere, packed as vc's key chips are. */
  kbd?: string;
  onSelect: () => void;
}

/** Three lines in the sidebar: name, status and age, project path. */
export function SessionRow({ name, state, status, age, path, plan, selected, kbd, onSelect }: SessionRowProps) {
  return (
    <button type="button" className="kd-session" aria-current={selected || undefined} onClick={onSelect}>
      <StatusRing state={state} size={14} />
      <span className="kd-session-name">
        {plan && (
          <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-session-plan">
            <circle cx="3.5" cy="8" r="2" />
            <circle cx="12.5" cy="8" r="2" />
            <path d="M5.5 8h5" />
          </svg>
        )}
        {name}
      </span>
      {kbd && <Kbd keys={kbd} />}
      <span className="kd-session-status">
        {status} · {age}
      </span>
      <span className="kd-session-path">{path}</span>
    </button>
  );
}
