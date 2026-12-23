import type { KeyboardEvent } from "react";
import { Kbd } from "./Kbd.js";
import { type RingState, StatusRing } from "./StatusRing.js";

/** Files not committed and commits not pushed; null when they couldn't be read. */
export type WorkLeft = { files: number; commits: number } | null;

interface SessionRowProps {
  name: string;
  state: RingState;
  /** "Question", "Working", "Done"… shown with the age as "Question · 2m". */
  status: string;
  age: string;
  path: string;
  /** What the folder holds that isn't committed or pushed; absent for nothing. */
  workLeft?: WorkLeft | undefined;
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

const counted = (n: number, what: string) => `${n} ${n === 1 ? what : `${what}s`}`;

/** One count at the end of the path line: a pencil or an arrow up, the number, and what it counts in words. */
function LeftMark({ icon, count, words }: { icon: string; count: number | "?"; words: string }) {
  return (
    <span className="kd-session-left" role="img" aria-label={words} title={words}>
      <svg viewBox="0 0 14 14" aria-hidden="true">
        <path d={icon} />
      </svg>
      {count}
    </span>
  );
}

const PENCIL = "M9.6 2.4l2 2L5 11l-2.6.6L3 9z";
const ARROW_UP = "M7 12V2.5M3 6.5l4-4 4 4";

/** A row's last line: where the session works, then the files not committed and the commits not pushed there. */
export function PathLine({ path, workLeft }: { path: string; workLeft: WorkLeft | undefined }) {
  const { files, commits } = workLeft ?? { files: 0, commits: 0 };
  return (
    <span className="kd-session-path">
      <span className="kd-session-where">{path}</span>
      {workLeft === null && <LeftMark icon={PENCIL} count="?" words="Couldn't read what isn't committed or pushed" />}
      {files > 0 && <LeftMark icon={PENCIL} count={files} words={`${counted(files, "file")} not committed`} />}
      {commits > 0 && <LeftMark icon={ARROW_UP} count={commits} words={`${counted(commits, "commit")} not pushed`} />}
    </span>
  );
}

/** Three lines in the sidebar: name, status and age, project path. */
export function SessionRow(props: SessionRowProps) {
  const { name, state, status, age, path, workLeft, plan, pull, own, selected, kbd, onSelect, onKeyDown } = props;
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
      <PathLine path={path} workLeft={workLeft} />
    </button>
  );
}
