import { type ReactNode, useEffect } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { SessionRow } from "../../ui/components/SessionRow.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { modKey, opensShortcuts, typing, windowKey } from "../keys.js";

/** The sidebar entry above the sessions, selected like one. */
export const NEEDS_YOU = "needs-you";
/** The sidebar entry below the sessions, selected like one. */
export const HISTORY = "history";
/** The sidebar entry for the Azure DevOps pull request inbox, selected like one. */
export const PULLS = "pulls";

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
  /** `?`: the shortcuts sheet. */
  onShortcuts: () => void;
  /** ⌘K: the palette. */
  onPalette: () => void;
  /** Whether the selected session shows its Review tab (⇧⌘R) instead of its view; null with no session selected. */
  review: boolean | null;
  onReview: (open: boolean) => void;
  /** ⌘R: rename the selected session. */
  onRename: () => void;
  /** ⌘⌫: archive the selected session. */
  onArchive: () => void;
  /** The footer's two ends: the app's state, and how many sessions run. */
  footer: [string, string];
  /** The usage meters, between the footer's two ends. */
  meters: ReactNode;
  /** A banner across the window under the title bar, such as the plan's limit; usually nothing. */
  banner: ReactNode;
  /** The shown session's menu, at the title bar's end; nothing outside a session. */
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
 * session, ⌘1–9 a session.
 */
function keyAction(key: string, p: KeyProps): (() => void) | undefined {
  if (key === "0") return () => p.onSelect(NEEDS_YOU);
  if (key === "⇧p") return () => p.onSelect(PULLS);
  if (key === "y") return () => p.onSelect(HISTORY);
  if (key === "j") return p.onNext;
  if (key === "n") return p.onNew;
  if (key === "k") return p.onPalette;
  const session = /^[1-9]$/.test(key) ? p.sessions[Number(key) - 1] : undefined;
  return session ? () => p.onSelect(session.id) : sessionKey(key, p);
}

/**
 * Klådler's window (plan step 2b, layout concept Queue): the title bar, the 240px sidebar of sessions with ⌘1–9,
 * the selected session beside it, and the footer.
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
    onRename,
    onArchive,
    footer,
    meters,
    banner,
    children,
  } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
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

  return (
    <div className="kd-window">
      <header className="kd-titlebar" data-inset={mac || undefined}>
        <span className="kd-titlebar-name">Klådler</span>
        {review !== null && (
          <fieldset className="kd-titlebar-tabs">
            <legend className="kd-sr-only">Show the session or its review</legend>
            <Button variant="quiet" aria-pressed={!review} onClick={() => onReview(false)}>
              Session
            </Button>
            <Button variant="quiet" aria-pressed={review} kbd={modKey(mac, "R", true)} onClick={() => onReview(true)}>
              Review
            </Button>
          </fieldset>
        )}
        {props.sessionMenu && <div className="kd-titlebar-end">{props.sessionMenu}</div>}
      </header>
      {banner}
      <nav className="kd-sidebar" aria-label="Sessions">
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
      </nav>
      <main className="kd-window-main">{children}</main>
      <footer className="kd-window-footer">
        <span>{footer[0]}</span>
        {meters}
        <span>{footer[1]}</span>
      </footer>
    </div>
  );
}
