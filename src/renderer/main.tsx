// Klådler's renderer (plan 0d4b). It draws the window's chrome (step 2b: title bar, sidebar, footer) and owns the
// window's session (0d4c1), which it shows with vc's session view, with Klådler's own chat column in vc's chat slot
// (0d4c2c2).

import { StrictMode, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { createSession, mountSessionView, type Session, type SessionState } from "visual-companion/session-view";
import "../ui/fonts.js";
import "../ui/tokens.css";
import "../ui/spark.css";
import "../ui/components.css";
import "./chat/chat.css";
import "./window/window.css";
import { ChatColumn } from "./chat/ChatColumn.js";
import { ageOf, folderName, shortPath, statusOf } from "./window/sessions.js";
import { type SessionEntry, Window } from "./window/Window.js";

/** The one session until the session manager (step 2a) starts more. */
const SESSION_ID = "session";
/** Ages are in whole minutes, so the row redraws twice a minute. */
const TICK_MS = 30_000;
const mac = navigator.userAgent.includes("Macintosh");

/** When the session's row last changed what it says, so the row can show for how long. */
function useSince(key: string): number {
  const [since, setSince] = useState({ key, at: Date.now() });
  if (since.key !== key) setSince({ key, at: Date.now() });
  return since.at;
}

function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** The footer's word for the app: the session's process may be gone, which the row's Stopped also says. */
function footerState(state: SessionState): string {
  if (state.connected) return "Ready";
  return state.unreachable ? "Can't reach the session" : "Connecting…";
}

function App({ session, showStage }: { session: Session; showStage: (host: HTMLElement) => void }) {
  const { state } = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [selected, setSelected] = useState<string | null>(SESSION_ID);
  const { ring, status } = statusOf(state);
  const since = useSince(status);
  const now = useNow();
  const cwd = state.context?.cwd ?? "";
  const sessions: SessionEntry[] = [
    {
      id: SESSION_ID,
      name: cwd ? folderName(cwd) : "Starting…",
      ring,
      status,
      age: ageOf(Math.max(0, now - since)),
      path: shortPath(cwd),
    },
  ];
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (host.current) showStage(host.current);
  }, [showStage]);
  return (
    <Window
      mac={mac}
      sessions={sessions}
      selected={selected}
      onSelect={setSelected}
      footer={[footerState(state), "1 session"]}
    >
      <div ref={host} className="kd-window-stage" />
    </Window>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Klådler's page has no #root");
const session = createSession();
session.open();
// vc's view is its own React root, made once: the window's root re-renders around it without remounting it. It
// mounts once its element is in the page, because its divider measures the space it has when it starts.
const stage = document.createElement("div");
stage.className = "kd-window-stage";
let mounted = false;
function showStage(host: HTMLElement): void {
  host.append(stage);
  if (mounted) return;
  mounted = true;
  mountSessionView(stage, session, (props) => <ChatColumn {...props} />);
}
createRoot(root).render(
  <StrictMode>
    <App session={session} showStage={showStage} />
  </StrictMode>,
);
