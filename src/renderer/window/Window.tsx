import { type ReactNode, useEffect } from "react";
import { SessionRow } from "../../ui/components/SessionRow.js";
import type { RingState } from "../../ui/components/StatusRing.js";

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
  selected: string | null;
  onSelect: (id: string) => void;
  /** The footer's two ends: the app's state, and how many sessions run. */
  footer: [string, string];
  /** The selected session's view. */
  children: ReactNode;
}

/** The session number (1–9) a key press selects: ⌘ and a digit on a Mac, Ctrl and a digit elsewhere. */
function sessionKey(e: KeyboardEvent, mac: boolean): number | null {
  const mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!mod || e.shiftKey || e.altKey || !/^[1-9]$/.test(e.key)) return null;
  return Number(e.key);
}

/**
 * Klådler's window (plan step 2b, layout concept Queue): the title bar, the 240px sidebar of sessions with ⌘1–9,
 * the selected session beside it, and the footer.
 */
export function Window({ mac, sessions, selected, onSelect, footer, children }: WindowProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = sessionKey(e, mac);
      const target = n === null ? undefined : sessions[n - 1];
      if (!target) return;
      e.preventDefault();
      onSelect(target.id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mac, sessions, onSelect]);

  return (
    <div className="kd-window">
      <header className="kd-titlebar" data-inset={mac || undefined}>
        <span className="kd-titlebar-name">Klådler</span>
      </header>
      <nav className="kd-sidebar" aria-label="Sessions">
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
              {...(i < 9 ? { kbd: `${mac ? "⌘" : "Ctrl"}${i + 1}` } : {})}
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
