import { Kbd } from "./Kbd.js";
import { type RingState, StatusRing } from "./StatusRing.js";

interface SessionRowProps {
  name: string;
  state: RingState;
  /** "Question", "Working", "Done"… shown with the age as "Question · 2m". */
  status: string;
  age: string;
  path: string;
  selected: boolean;
  /** 1–9 for the first nine rows: shown as ⌘n. */
  index?: number;
  onSelect: () => void;
}

/** Three lines in the sidebar: name, status and age, project path. */
export function SessionRow({ name, state, status, age, path, selected, index, onSelect }: SessionRowProps) {
  return (
    <button type="button" className="kd-session" aria-current={selected || undefined} onClick={onSelect}>
      <StatusRing state={state} size={14} />
      <span className="kd-session-name">{name}</span>
      {index !== undefined && <Kbd keys={`⌘${index}`} />}
      <span className="kd-session-status">
        {status} · {age}
      </span>
      <span className="kd-session-path">{path}</span>
    </button>
  );
}
