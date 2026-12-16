import { type DragEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { SessionRow } from "../../ui/components/SessionRow.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { modKey, opensLeader, opensShortcuts, typing, windowKey } from "../keys.js";
import { focusMessageBox, focusPane, normalKey, useKeyMode, useViewFocus } from "./focus.js";
import { Leader } from "./Leader.js";

/** The sidebar entry above the sessions, selected like one. */
export const NEEDS_YOU = "needs-you";
/** The sidebar entry below the sessions, selected like one. */
export const HISTORY = "history";
/** The sidebar entry for the Azure DevOps pull request inbox, selected like one. */
export const PULLS = "pulls";
/** The window's home, picked on purpose: shown even while sessions are open, until the user picks something else. */
export const HOME = "home";

/** One row of the sidebar's SESSIONS list. */
export interface SessionEntry {
  id: string;
  name: string;
  ring: RingState;
  status: string;
  age: string;
  path: string;
}

interface WindowProps {
  /** macOS: the title bar leaves room for the traffic lights, and ⌘ is the shortcut key (Ctrl elsewhere). */
  mac: boolean;
  sessions: readonly SessionEntry[];
  /** How many cards wait in Needs you. */
  waiting: number;
  /** How many pull requests want something from you. */
  pulls: number;
  /** A session's id, NEEDS_YOU, PULLS or HISTORY. */
  selected: string | null;
  onSelect: (id: string) => void;
  /** ⌘J: the next card that waits. */
  onNext: () => void;
  /** ⌘N: the New session sheet. */
  onNew: () => void;
  /** A folder dropped on the sidebar's "No sessions yet": a session starts there. */
  onDropFolder: (folder: File) => void;
  /** `?`: the shortcuts sheet. */
  onShortcuts: () => void;
  /** ⌘K: the palette. */
  onPalette: () => void;
  /** Whether the selected session shows its review (⇧⌘R) instead of its view; null with no session selected. */
  review: boolean | null;
  onReview: (open: boolean) => void;
  /** The title bar's light or dark switch. */
  onTheme: () => void;
  /** Space ,: the Settings window. */
  onSettings: () => void;
  /** ⌘R: rename the selected session. */
  onRename: () => void;
  /** ⌘⌫: archive the selected session. */
  onArchive: () => void;
  /** Said at the status bar's left end in place of what the shown session is doing, such as an error. */
  notice: string | null;
  /** The usage meters, at the sidebar's foot. */
  meters: ReactNode;
  /** Home's setup checks, above the meters; null on every other view. */
  setup: ReactNode;
  /** A banner across the window under the title bar, such as the plan's limit; usually nothing. */
  banner: ReactNode;
  /** The shown session's menu (model · effort · ctx), at the status bar's right end; nothing outside a session. */
  sessionMenu?: ReactNode;
  /** The selected session's view. */
  children: ReactNode;
}

/** Whether a key went to a sheet or popover, which covers the session the window's keys act on. */
const inDialog = (target: EventTarget | null) =>
  target instanceof Element && target.closest('[role="dialog"]') !== null;

type KeyProps = Pick<
  WindowProps,
  "sessions" | "onSelect" | "onNext" | "onNew" | "onPalette" | "review" | "onReview" | "onRename" | "onArchive"
>;

/** The keys that act on the selected session: ⇧⌘R the Review tab, ⌘R Rename, ⌘⌫ Archive. */
function sessionKey(key: string, p: KeyProps): (() => void) | undefined {
  const review = p.review;
  if (review === null) return undefined;
  if (key === "⇧r") return () => p.onReview(!review);
  if (key === "r") return p.onRename;
  if (key === "backspace") return p.onArchive;
  return undefined;
}

/**
 * What a window key does: ⌘K the palette, ⌘0 Needs you, ⇧⌘P Pull requests, ⌘Y History, ⌘J the next card, ⌘N a new
 * session in the sheet, ⇧⌘N home's composer, ⌘1–9 a session.
 */
function keyAction(key: string, p: KeyProps): (() => void) | undefined {
  if (key === "0") return () => p.onSelect(NEEDS_YOU);
  if (key === "⇧p") return () => p.onSelect(PULLS);
  if (key === "y") return () => p.onSelect(HISTORY);
  if (key === "j") return p.onNext;
  if (key === "n") return p.onNew;
  if (key === "⇧n") return () => p.onSelect(HOME);
  if (key === "k") return p.onPalette;
  const session = /^[1-9]$/.test(key) ? p.sessions[Number(key) - 1] : undefined;
  return session ? () => p.onSelect(session.id) : sessionKey(key, p);
}

type LeaderProps = Pick<
  WindowProps,
  | "sessions"
  | "onSelect"
  | "onNext"
  | "onNew"
  | "review"
  | "onReview"
  | "onTheme"
  | "onSettings"
  | "onPalette"
  | "onShortcuts"
>;

/** Keys that are only held for the next one, such as Shift for `?`: the panel waits through them. */
const HELD = new Set(["Shift", "Meta", "Control", "Alt", "CapsLock"]);

/** What a key after Space does (plan M2 K3): the columns of the leader panel, `leaderGroups` in keys.ts. */
function leaderAction(
  key: string,
  p: LeaderProps,
  sidebar: HTMLElement | null,
  main: HTMLElement | null,
): (() => void) | undefined {
  const review = p.review;
  const acts = new Map<string, () => void>([
    ["n", () => p.onSelect(NEEDS_YOU)],
    ["j", p.onNext],
    ["p", () => p.onSelect(PULLS)],
    ["y", () => p.onSelect(HISTORY)],
    ["o", () => p.onSelect(HOME)],
    ["s", p.onNew],
    ["h", () => focusPane(-1, sidebar, main)],
    ["l", () => focusPane(1, sidebar, main)],
    ["t", p.onTheme],
    [",", p.onSettings],
    ["k", p.onPalette],
    ["?", p.onShortcuts],
  ]);
  if (review !== null) {
    acts.set("r", () => p.onReview(!review));
    // Under the Review tab the message box is hidden, so m goes back to the session, whose view focuses it.
    acts.set("m", () => (review ? p.onReview(false) : focusMessageBox(main)));
  }
  const session = /^[1-9]$/.test(key) ? p.sessions[Number(key) - 1] : undefined;
  return session ? () => p.onSelect(session.id) : acts.get(key);
}

/** The status bar's words: what the shown session is doing (`Waiting on you · Question · 11m`), else how many run. */
function statusWords(shown: SessionEntry | undefined, count: number): string {
  if (!shown) return count === 0 ? "No sessions running" : count === 1 ? "1 session" : `${count} sessions`;
  return [shown.ring === "waiting" ? "Waiting on you" : null, shown.status, shown.age].filter(Boolean).join(" · ");
}

/** The sidebar's SESSIONS while there are none (board First): where a dropped folder starts one. */
function NoSessions({ onDropFolder }: { onDropFolder: (folder: File) => void }) {
  const [over, setOver] = useState(false);
  const hover = (e: DragEvent) => {
    e.preventDefault();
    setOver(true);
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const folder = e.dataTransfer.files[0];
    if (folder) onDropFolder(folder);
  };
  return (
    <section
      className="kd-sidebar-empty"
      aria-label="No sessions yet"
      data-over={over || undefined}
      onDragOver={hover}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
    >
      <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
        <path d="M2 4.5h4l1.5 1.5H14v6.5H2z" />
      </svg>
      <span className="kd-sidebar-empty-title">No sessions yet</span>
      <span>Drop a folder here to start one. Each session is Claude Code working in one folder.</span>
    </section>
  );
}

/** The views of the window's own, named in the breadcrumb across all projects. */
const OWN_VIEWS: Record<string, string> = { [NEEDS_YOU]: "Needs you", [PULLS]: "Pull requests", [HISTORY]: "History" };

/**
 * Where the window is: the shown session's ring, folder and name, then its Review (⇧⌘R) to open, or Review while it
 * shows; or one of the window's own views across all projects. Home, with nothing selected, has none.
 */
function Breadcrumb(props: {
  mac: boolean;
  selected: string | null;
  shown: SessionEntry | undefined;
  waiting: number;
  review: boolean | null;
  onReview: (open: boolean) => void;
}) {
  const { mac, selected, shown, waiting, review, onReview } = props;
  const own = selected === null ? undefined : OWN_VIEWS[selected];
  if (!shown && !own) return <div className="kd-crumb" />;
  return (
    <nav className="kd-crumb" aria-label="Where you are">
      {shown && <StatusRing state={shown.ring} size={14} />}
      {selected === NEEDS_YOU && <StatusRing state={waiting > 0 ? "waiting" : "done"} size={14} />}
      <span className="kd-crumb-place">{shown ? shown.path : "all projects"}</span>
      <span aria-hidden="true">/</span>
      {review ? (
        <button type="button" className="kd-crumb-back" onClick={() => onReview(false)}>
          {shown?.name}
        </button>
      ) : (
        <span className="kd-crumb-title">{shown ? shown.name : own}</span>
      )}
      {review && (
        <>
          <span aria-hidden="true">/</span>
          <span className="kd-crumb-title">Review</span>
        </>
      )}
      {review === false && (
        <Button variant="quiet" kbd={modKey(mac, "R", true)} onClick={() => onReview(true)}>
          Review
        </Button>
      )}
    </nav>
  );
}

/**
 * Klådler's window (plan step 2b, layout concept Queue; board App flows queue and session): the title bar with
 * the breadcrumb, the ⌘K search, the waiting pill and the light or dark switch; the 240px sidebar of sessions with
 * ⌘1–9 and the usage at its foot; the selected session beside it, over the status bar.
 */
export function Window(props: WindowProps) {
  const {
    mac,
    sessions,
    waiting,
    pulls,
    selected,
    onSelect,
    onNext,
    onNew,
    onShortcuts,
    onPalette,
    review,
    onReview,
    onTheme,
    onSettings,
    onRename,
    onArchive,
    notice,
    meters,
    setup,
    banner,
    children,
  } = props;
  const main = useRef<HTMLElement>(null);
  const sidebar = useRef<HTMLElement>(null);
  const lastG = useRef({ at: 0 });
  const [leader, setLeader] = useState(false);
  const typed = useKeyMode();
  const mode = leader ? "space" : typed;
  useViewFocus(main, `${selected}:${review}`);
  useEffect(() => {
    const open = (e: KeyboardEvent) => {
      if (!opensLeader(e)) return;
      // Preventing Space's keydown also keeps a focused button from clicking: ↵ presses it (decision 0016).
      e.preventDefault();
      setLeader(true);
    };
    window.addEventListener("keydown", open);
    return () => window.removeEventListener("keydown", open);
  }, []);
  useEffect(() => {
    if (!leader) return;
    // Capture on the window, so the key after Space reaches nothing else: not a view's own keys, nor a focused button.
    const onKey = (e: KeyboardEvent) => {
      if (HELD.has(e.key)) return;
      // A ⌘ key does what it always does, and closes the panel.
      if (e.metaKey || e.ctrlKey || e.altKey) return setLeader(false);
      e.preventDefault();
      e.stopImmediatePropagation();
      // Space held down repeats; the panel stays for the key after it.
      if (e.repeat) return;
      setLeader(false);
      const props = {
        sessions,
        onSelect,
        onNext,
        onNew,
        review,
        onReview,
        onTheme,
        onSettings,
        onPalette,
        onShortcuts,
      };
      leaderAction(e.key, props, sidebar.current, main.current)?.();
    };
    const close = () => setLeader(false);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", close, true);
    window.addEventListener("blur", close);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", close, true);
      window.removeEventListener("blur", close);
    };
  }, [leader, sessions, onSelect, onNext, onNew, review, onReview, onTheme, onSettings, onPalette, onShortcuts]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (normalKey(e, main.current, lastG.current)) return;
      if (opensShortcuts(e)) {
        e.preventDefault();
        return onShortcuts();
      }
      const key = windowKey(e, mac);
      // ⌘⌫ in a text field deletes the line, so it archives only from outside one, and never from under a sheet.
      if (key === null || (key === "backspace" && (typing(e.target) || inDialog(e.target)))) return;
      const act = keyAction(key, {
        sessions,
        onSelect,
        onNext,
        onNew,
        onPalette,
        review,
        onReview,
        onRename,
        onArchive,
      });
      if (!act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mac, sessions, onSelect, onNext, onNew, onShortcuts, onPalette, review, onReview, onRename, onArchive]);

  const shown = sessions.find((s) => s.id === selected);
  return (
    <div className="kd-window">
      <header className="kd-titlebar" data-inset={mac || undefined}>
        <span className="kd-titlebar-name">Klådler</span>
        <Breadcrumb mac={mac} selected={selected} shown={shown} waiting={waiting} review={review} onReview={onReview} />
        <button type="button" className="kd-titlebar-search" onClick={onPalette}>
          <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.5 10.5 14 14" />
          </svg>
          <span>Search sessions, screens, commands</span>
          <Kbd keys={modKey(mac, "K")} />
        </button>
        <div className="kd-titlebar-end">
          {waiting > 0 && (
            <button type="button" className="kd-titlebar-waiting" onClick={() => onSelect(NEEDS_YOU)}>
              <StatusRing state="waiting" size={12} />
              {`waiting ${waiting}`}
            </button>
          )}
          <button type="button" className="kd-titlebar-theme" aria-label="Switch light or dark" onClick={onTheme}>
            <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true">
              <path d="M13 9.5A5.5 5.5 0 1 1 6.5 3a4.5 4.5 0 0 0 6.5 6.5z" />
            </svg>
          </button>
        </div>
      </header>
      {banner}
      <nav ref={sidebar} className="kd-sidebar" aria-label="Sessions" data-nav-list=".kd-sidebar-entry, .kd-session">
        <button
          type="button"
          className="kd-sidebar-entry"
          aria-current={selected === NEEDS_YOU || undefined}
          onClick={() => onSelect(NEEDS_YOU)}
        >
          <StatusRing state={waiting > 0 ? "waiting" : "idle"} size={14} />
          <span className="kd-sidebar-entry-name">Needs you</span>
          <span className="kd-sidebar-count">{waiting}</span>
          <Kbd keys={modKey(mac, "0")} />
        </button>
        <button type="button" className="kd-sidebar-entry" onClick={onNew}>
          {/* The same 14px box as Needs you's ring, so the two names line up. */}
          <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="kd-sidebar-plus">
            <path d="M7 2v10M2 7h10" />
          </svg>
          <span className="kd-sidebar-entry-name">New session</span>
          <Kbd keys={modKey(mac, "N")} />
        </button>
        <button
          type="button"
          className="kd-sidebar-entry"
          aria-current={selected === PULLS || undefined}
          onClick={() => onSelect(PULLS)}
        >
          {/* A branch and its merge, in the same 14px box as Needs you's ring. */}
          <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="kd-sidebar-plus">
            <circle cx="3.5" cy="3" r="1.5" fill="none" />
            <circle cx="3.5" cy="11" r="1.5" fill="none" />
            <circle cx="10.5" cy="11" r="1.5" fill="none" />
            <path d="M3.5 4.5v5M10.5 9.5V6a1.5 1.5 0 0 0-1.5-1.5H6.5" fill="none" />
          </svg>
          <span className="kd-sidebar-entry-name">Pull requests</span>
          {pulls > 0 && <span className="kd-sidebar-count">{pulls}</span>}
          <Kbd keys={modKey(mac, "P", true)} />
        </button>
        <h2 className="kd-sidebar-caps">Sessions</h2>
        <div className="kd-sidebar-list">
          {sessions.length === 0 && <NoSessions onDropFolder={props.onDropFolder} />}
          {sessions.map((s, i) => (
            <SessionRow
              key={s.id}
              name={s.name}
              state={s.ring}
              status={s.status}
              age={s.age}
              path={s.path}
              selected={s.id === selected}
              {...(i < 9 ? { kbd: modKey(mac, String(i + 1)) } : {})}
              onSelect={() => onSelect(s.id)}
            />
          ))}
        </div>
        <button
          type="button"
          className="kd-sidebar-entry kd-sidebar-history"
          aria-current={selected === HISTORY || undefined}
          onClick={() => onSelect(HISTORY)}
        >
          {/* A clock in the same 14px box as Needs you's ring. */}
          <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="kd-sidebar-plus">
            <circle cx="7" cy="7" r="5.5" fill="none" />
            <path d="M7 4v3l2 1.5" fill="none" />
          </svg>
          <span className="kd-sidebar-entry-name">History</span>
          <Kbd keys={modKey(mac, "Y")} />
        </button>
        {setup}
        <div className="kd-sidebar-foot">{meters}</div>
      </nav>
      {/* tabIndex -1: focus rests on the view itself while it has nothing better, so its keys reach it. */}
      <main ref={main} className="kd-window-main" tabIndex={-1}>
        {children}
      </main>
      {leader && <Leader mac={mac} />}
      <footer className="kd-window-footer">
        <span
          className="kd-mode"
          data-mode={mode}
          title="Keyboard mode: INSERT while you type, NORMAL where keys act, SPACE for the key after Space"
        >
          {mode.toUpperCase()}
        </span>
        {notice === null && shown && <StatusRing state={shown.ring} size={12} />}
        <span className="kd-window-status">{notice ?? statusWords(shown, sessions.length)}</span>
        {props.sessionMenu}
      </footer>
    </div>
  );
}
