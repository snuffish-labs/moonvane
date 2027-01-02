import type { KeyboardEvent, ReactNode } from "react";
import type { Checked } from "../../shared/test-runs.js";
import { Kbd } from "./Kbd.js";
import { type RingState, StatusRing } from "./StatusRing.js";

/** What changed in the session's folder since you looked at it: lines added and removed, and the turns it ended. */
export type Since = { added: number; removed: number; turns: number };

/** Files not committed and commits not pushed; null when they couldn't be read. */
export type WorkLeft = { files: number; commits: number } | null;

interface SessionRowProps {
  name: string;
  /** On the sidebar's rail, the word under the ring that tells the session apart. */
  word?: string | undefined;
  state: RingState;
  /** "Question", "Working", "Done"… shown with the age as "Question · 2m". */
  status: string;
  /** Absent where the status says all there is. */
  age?: string | undefined;
  /** How far Claude's checklist is, "4 of 8", said before Working. */
  steps?: string | undefined;
  /** Optional inline pill after status/age (e.g. non-default provider badge when multiple providers run). */
  badge?: ReactNode;
  /** "" where something over the row says it: what isn't committed or pushed then ends the status line. */
  path: string;
  /** The whole path, on hover, where `path` is not one. */
  folder?: string | undefined;
  /** How a done session's work was checked: said after the status, in place of the age. */
  checked?: Checked | undefined;
  /** What changed since you looked at the session: a line of its own under the status; absent for nothing. */
  since?: Since | undefined;
  /** What a cloud session that is done pushed, against the branch it started from: a line under the status. */
  pushed?: Ahead | undefined;
  /** When a cloud session was brought home, "09:40", or what it "2 pushed since": a line under what it pushed. */
  home?: string | undefined;
  /** The sessions its work would conflict with: a line of words each, under what changed. */
  clashes?: readonly Clash[] | undefined;
  /** What the folder holds that isn't committed or pushed; absent for nothing. */
  workLeft?: WorkLeft | undefined;
  /** What happens to the folder's branch, a line each under the path; absent for nothing. */
  branch?: readonly string[] | undefined;
  /** A plan's row (plan HO3a): its name starts with the plan strip's link icon. */
  plan?: boolean;
  /** A review session's row (RS2): its name starts with the pull request's icon, and how far it is shows whole. */
  pull?: boolean;
  /** It started on a schedule: its name starts with a clock. */
  scheduled?: boolean;
  /** Your own pull request's session: what it says shows whole too. */
  own?: boolean;
  /** It is on your own server: since when that can't be reached shows whole too. */
  server?: boolean;
  /** Its workspace is pinned: its name starts with a pin. */
  pinned?: boolean;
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

/** A clock, before the name of a session that started on a schedule. */
export function ClockIcon() {
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" role="img" aria-label="Scheduled," className="kd-session-plan">
      <circle cx="7" cy="7" r="5.25" />
      <path d="M7 4v3l1.75 1.25" />
    </svg>
  );
}

/** A solid pin leaning right, before the name of a pinned workspace. */
export function PinIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" role="img" aria-label="Pinned," className="kd-session-pin">
      <path transform="rotate(40 12 12)" d="M8 3h8M9 3v7l-3 4v1h12v-1l-3-4V3zM12 15v7" />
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

/** A row's line for what changed since you looked: lines added and removed, then the turns in between. */
export function SinceLine({ since }: { since: Since | undefined }) {
  if (!since) return null;
  return (
    <span className="kd-session-since">
      <span data-kind="add">+{since.added}</span> <span data-kind="del">−{since.removed}</span> since you looked
      {since.turns > 0 && ` · ${counted(since.turns, "turn")}`}
    </span>
  );
}

/** The commits a cloud session pushed, and the lines they add and remove. */
export type Ahead = { commits: number; added: number; removed: number };

export function PushedLine({ pushed }: { pushed: Ahead | undefined }) {
  if (!pushed) return null;
  return (
    <span className="kd-session-since">
      <span data-kind="add">+{pushed.added}</span> <span data-kind="del">−{pushed.removed}</span> pushed ·{" "}
      {counted(pushed.commits, "commit")}
    </span>
  );
}

/**
 * Another session whose work would conflict with this one's: its name, the first file by its own name and by its path
 * in the repository, how many more files, and the commit where the two parted.
 */
export type Clash = { id: string; name: string; file: string; path: string; more: number; parted: string };

const WARNING = "M7 1.5l5.5 10h-11zM7 6v2.6M7 10.2v.3";

interface ClashLinesProps {
  clashes: readonly Clash[] | undefined;
  /** Picking a line; without it the lines are words, as inside a row, which is itself a button. */
  onPick?: (clash: Clash) => void;
}

/** A row's lines for the sessions its work would conflict with if their folders were merged now, one each. */
export function ClashLines({ clashes, onPick }: ClashLinesProps) {
  return clashes?.map((clash) => {
    const line = (
      <>
        <svg viewBox="0 0 14 14" aria-hidden="true">
          <path d={WARNING} />
        </svg>
        {`Would conflict with ${clash.name} · ${clash.file}${clash.more > 0 ? ` and ${clash.more} more` : ""}`}
      </>
    );
    if (!onPick) {
      return (
        <span key={clash.id} className="kd-session-clash">
          {line}
        </span>
      );
    }
    return (
      <button key={clash.id} type="button" className="kd-session-clash" onClick={() => onPick(clash)}>
        {line}
      </button>
    );
  });
}

/** The files not committed and the commits not pushed, or that they couldn't be read. */
export function WorkLeftMarks({ workLeft }: { workLeft: WorkLeft | undefined }) {
  const { files, commits } = workLeft ?? { files: 0, commits: 0 };
  return (
    <>
      {workLeft === null && <LeftMark icon={PENCIL} count="?" words="Couldn't read what isn't committed or pushed" />}
      {files > 0 && <LeftMark icon={PENCIL} count={files} words={`${counted(files, "file")} not committed`} />}
      {commits > 0 && <LeftMark icon={ARROW_UP} count={commits} words={`${counted(commits, "commit")} not pushed`} />}
    </>
  );
}

interface PathLineProps {
  path: string;
  /** The whole path, on hover. */
  folder?: string | undefined;
  workLeft: WorkLeft | undefined;
  /** What happens to the folder's branch, a line each. */
  branch?: readonly string[] | undefined;
}

/**
 * A row's last lines: where the session works, with the files not committed and the commits not pushed there, then what
 * happens to that folder's branch.
 */
export function PathLine({ path, folder, workLeft, branch }: PathLineProps) {
  return (
    <>
      {path !== "" && (
        <span className="kd-session-path">
          <span className="kd-session-where" title={folder}>
            {path}
          </span>
          <WorkLeftMarks workLeft={workLeft} />
        </span>
      )}
      {branch?.map((line) => (
        <span key={line} className="kd-session-branch">
          {line}
        </span>
      ))}
    </>
  );
}

const TICK = "M2.5 7.4l2.9 2.8 6.1-6.4";
const CROSS = "M3.5 3.5l7 7M10.5 3.5l-7 7";

/** What a done row says of how its work was checked, as MoonVane read it from the session's record. */
function checkedWords(checked: Checked): string {
  if (checked.tests === "none") return "no test run since the last edit";
  if (checked.tests === "failed") return "the last test run failed";
  // A run whose output MoonVane can't count ran, which is all it knows.
  const passed = checked.tests === "passed" ? `, ${checked.count} passed` : "";
  return `tests ran after the last edit${passed}`;
}

interface StatusLineProps {
  status: string;
  age: string | undefined;
  steps?: string | undefined;
  badge?: ReactNode;
  /** A pull request's session: what it says shows whole, and a review's has no age. */
  pull?: boolean | undefined;
  own?: boolean | undefined;
  server?: boolean | undefined;
  checked?: Checked | undefined;
  /** What isn't committed or pushed, on a row with no path line to end with it. */
  workLeft?: WorkLeft | undefined;
}

/** A row's second line: status and age, or how a done session's work was checked, after a tick or a cross. */
export function StatusLine({ status, age, steps, badge, pull, own, server, checked, workLeft }: StatusLineProps) {
  if (!checked) {
    // Before any other words, such as a plan's phase or a coordinator's sessions, the count would read as theirs.
    const far = status === "Working" ? steps : undefined;
    return (
      <span className="kd-session-status" data-wrap={pull || own || server || undefined}>
        <span>{[far, status, pull ? undefined : age].filter((w) => w !== undefined).join(" · ")}</span>
        {badge}
        <WorkLeftMarks workLeft={workLeft} />
      </span>
    );
  }
  return (
    <span className="kd-session-status" data-wrap data-checked={checked.tests}>
      <svg viewBox="0 0 14 14" aria-hidden="true">
        <path d={checked.tests === "passed" || checked.tests === "ran" ? TICK : CROSS} />
      </svg>
      {`${status} · ${checkedWords(checked)}`}
      {badge}
      <WorkLeftMarks workLeft={workLeft} />
    </span>
  );
}

/** The word under a ring on the sidebar's rail. Only for the eye: the row keeps its whole name for a screen reader. */
export function RailWord({ word }: { word: string | undefined }) {
  return (
    word && (
      <span className="kd-rail-word" aria-hidden="true">
        {word}
      </span>
    )
  );
}

/** Three lines in the sidebar: name, status and age, project path. On its rail they are the row's card. */
export function SessionRow(props: SessionRowProps) {
  const { name, state, status, age, path, checked, since, clashes, workLeft, plan, pull, own, pinned, selected, kbd } =
    props;
  const { pushed, badge } = props;
  return (
    <button
      type="button"
      className="kd-session"
      aria-current={selected || undefined}
      onClick={props.onSelect}
      onKeyDown={props.onKeyDown}
    >
      <StatusRing state={state} size={14} />
      <RailWord word={props.word} />
      <span className="kd-session-words">
        <span className="kd-session-name">
          {pinned && <PinIcon />}
          {plan && (
            <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true" className="kd-session-plan">
              <circle cx="3.5" cy="8" r="2" />
              <circle cx="12.5" cy="8" r="2" />
              <path d="M5.5 8h5" />
            </svg>
          )}
          {pull && <PullIcon />}
          {props.scheduled && <ClockIcon />}
          {name}
        </span>
        {kbd && <Kbd keys={kbd} />}
        <StatusLine
          {...{ status, age, badge, pull, own, checked }}
          steps={props.steps}
          server={props.server}
          workLeft={path === "" ? workLeft : undefined}
        />
        <SinceLine since={since} />
        <PushedLine pushed={pushed} />
        {props.home && <span className="kd-session-since">Brought home · {props.home}</span>}
        <ClashLines clashes={clashes} />
        <PathLine path={path} folder={props.folder} workLeft={workLeft} branch={props.branch} />
      </span>
    </button>
  );
}

/** The states that the ring of a thin row says by itself, so the row ends with how long it has been so. */
const RING_SAYS = ["Idle", "Working", "Done"];
/** What a done thin row ends with in place of that, where its work wasn't checked. */
const UNCHECKED: Partial<Record<Checked["tests"], string>> = { failed: "tests failed", none: "no test run" };

/** One line for a session under the one that started it (board SU-tree): its name, then how long, or what it is at. */
export function ThinRow(
  props: Pick<
    SessionRowProps,
    | "name"
    | "word"
    | "state"
    | "status"
    | "age"
    | "badge"
    | "checked"
    | "clashes"
    | "selected"
    | "onSelect"
    | "onKeyDown"
  > & {
    /** What the one that started it is called, which only the line down the left shows. */
    under: string | undefined;
  },
) {
  const { name, status, age, badge, checked, under } = props;
  const unchecked = checked && UNCHECKED[checked.tests];
  const end = unchecked ?? (RING_SAYS.includes(status) ? age : undefined);
  return (
    <button
      type="button"
      className="kd-session"
      aria-current={props.selected || undefined}
      onClick={props.onSelect}
      onKeyDown={props.onKeyDown}
    >
      <StatusRing state={props.state} size={14} />
      <RailWord word={props.word} />
      <span className="kd-session-words">
        <span className="kd-session-name">{name}</span>
        <span className="kd-session-end" data-checked={unchecked && checked.tests}>
          {end !== undefined && <span className="kd-sr-only">{status} </span>}
          {end ?? status}
        </span>
        {badge}
        <ClashLines clashes={props.clashes} />
        {under !== undefined && <span className="kd-sr-only">, under {under}</span>}
      </span>
    </button>
  );
}
