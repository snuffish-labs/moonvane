import { type ReactNode, useEffect } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { SessionRow } from "../../ui/components/SessionRow.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";

/** The sidebar entry above the sessions, selected like one. */
export const NEEDS_YOU = "needs-you";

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
  /** A session's id, or NEEDS_YOU. */
  selected: string | null;
  onSelect: (id: string) => void;
  /** ⌘J: the next card that waits. */
  onNext: () => void;
  /** ⌘N: the New session sheet. */
  onNew: () => void;
  /** Whether the selected session shows its Review tab (⇧⌘R) instead of its view; null with no session selected. */
  review: boolean | null;
  onReview: (open: boolean) => void;
  /** The footer's two ends: the app's state, and how many sessions run. */
  footer: [string, string];
  /** The usage meters, between the footer's two ends. */
  meters: ReactNode;
  /** A banner across the window under the title bar, such as the plan's limit; usually nothing. */
  banner: ReactNode;
  /** The selected session's view. */
  children: ReactNode;
}

/** The key pressed with ⌘ on a Mac, or Ctrl elsewhere, "⇧" first with Shift ("⇧r"); null for anything else. */
function windowKey(e: KeyboardEvent, mac: boolean): string | null {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && !e.altKey ? `${e.shiftKey ? "⇧" : ""}${e.key.toLowerCase()}` : null;
}

/** What a window key does: ⌘0 Needs you, ⌘J the next card, ⌘N a new session, ⇧⌘R the Review tab, ⌘1–9 a session. */
function keyAction(
  key: string,
  p: Pick<WindowProps, "sessions" | "onSelect" | "onNext" | "onNew" | "review" | "onReview">,
): (() => void) | undefined {
  if (key === "0") return () => p.onSelect(NEEDS_YOU);
  if (key === "j") return p.onNext;
  if (key === "n") return p.onNew;
  const review = p.review;
  if (key === "⇧r" && review !== null) return () => p.onReview(!review);
  const session = /^[1-9]$/.test(key) ? p.sessions[Number(key) - 1] : undefined;
  return session && (() => p.onSelect(session.id));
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
    selected,
    onSelect,
    onNext,
    onNew,
    review,
    onReview,
    footer,
    meters,
    banner,
    children,
  } = props;
  const mod = mac ? "⌘" : "Ctrl";
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = windowKey(e, mac);
      const act = key === null ? undefined : keyAction(key, { sessions, onSelect, onNext, onNew, review, onReview });
      if (!act) return;
      e.preventDefault();
      act();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mac, sessions, onSelect, onNext, onNew, review, onReview]);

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
            <Button variant="quiet" aria-pressed={review} kbd={mac ? "⇧⌘R" : "Ctrl⇧R"} onClick={() => onReview(true)}>
              Review
            </Button>
          </fieldset>
        )}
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
          <Kbd keys={`${mod}0`} />
        </button>
        <button type="button" className="kd-sidebar-entry" onClick={onNew}>
          {/* The same 14px box as Needs you's ring, so the two names line up. */}
          <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="kd-sidebar-plus">
            <path d="M7 2v10M2 7h10" />
          </svg>
          <span className="kd-sidebar-entry-name">New session</span>
          <Kbd keys={`${mod}N`} />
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
              {...(i < 9 ? { kbd: `${mod}${i + 1}` } : {})}
              onSelect={() => onSelect(s.id)}
            />
          ))}
        </div>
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
