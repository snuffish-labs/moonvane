import { type ReactNode, useEffect } from "react";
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
  /** The footer's two ends: the app's state, and how many sessions run. */
  footer: [string, string];
  /** The selected session's view. */
  children: ReactNode;
}

/** The key pressed with ⌘ alone on a Mac, or Ctrl alone elsewhere; null for anything else. */
function windowKey(e: KeyboardEvent, mac: boolean): string | null {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  return mod && !e.shiftKey && !e.altKey ? e.key.toLowerCase() : null;
}

/**
 * Klådler's window (plan step 2b, layout concept Queue): the title bar, the 240px sidebar of sessions with ⌘1–9,
 * the selected session beside it, and the footer.
 */
export function Window({ mac, sessions, waiting, selected, onSelect, onNext, footer, children }: WindowProps) {
  const mod = mac ? "⌘" : "Ctrl";
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const key = windowKey(e, mac);
      const session = key && /^[1-9]$/.test(key) ? sessions[Number(key) - 1] : undefined;
      if (key === "0") onSelect(NEEDS_YOU);
      else if (key === "j") onNext();
      else if (session) onSelect(session.id);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mac, sessions, onSelect, onNext]);

  return (
    <div className="kd-window">
      <header className="kd-titlebar" data-inset={mac || undefined}>
        <span className="kd-titlebar-name">Klådler</span>
      </header>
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
        <span>{footer[1]}</span>
      </footer>
    </div>
  );
}
