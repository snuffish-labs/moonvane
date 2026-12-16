// Klådler's renderer (plan 0d4b). It draws the window's chrome (step 2b: title bar, sidebar, footer) and owns the
// window's session (0d4c1), which it shows with vc's session view, with Klådler's own chat column in vc's chat slot
// (0d4c2c2).

import type { CardAnswer } from "@kladler/core/protocol";
import { StrictMode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { createSession, mountSessionView, type Session, type SessionState } from "visual-companion/session-view";
import "../ui/fonts.js";
import "../ui/tokens.css";
import "../ui/spark.css";
import "../ui/components.css";
import "./chat/chat.css";
import "./window/window.css";
import "./needs-you/needs-you.css";
import type { Waiting } from "../needs-you.js";
import { needsYou } from "./bridge.js";
import { ChatColumn } from "./chat/ChatColumn.js";
import { NeedsYou, shownCard } from "./needs-you/NeedsYou.js";
import { ageOf, folderName, shortPath, statusOf } from "./window/sessions.js";
import { NEEDS_YOU, type SessionEntry, Window } from "./window/Window.js";

/** The one session until the session manager (step 2a) starts more: main calls the launch session "1". */
const SESSION_ID = "1";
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

/** Every session's open cards, as main's Needs you queue has them. */
function useQueue(): readonly Waiting[] {
  const [queue, setQueue] = useState<readonly Waiting[]>([]);
  useEffect(() => needsYou().onQueue(setQueue), []);
  return queue;
}

function App({ session, showStage }: { session: Session; showStage: (host: HTMLElement) => void }) {
  const { state } = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [selected, setSelected] = useState<string | null>(SESSION_ID);
  const queue = useQueue();
  const [openCard, setOpenCard] = useState<string | null>(null);
  // The card Needs you shows (its oldest when none was picked, or the picked one is gone); none outside it, so
  // ⌘J from a session opens the oldest.
  const showing = selected === NEEDS_YOU ? shownCard(queue, openCard)?.card.id : undefined;
  const next = useCallback(() => {
    void needsYou()
      .next(showing)
      .then((to) => {
        if (!to) return;
        setOpenCard(to.cardId);
        setSelected(NEEDS_YOU);
      });
  }, [showing]);
  const { ring, status } = statusOf(state);
  const since = useSince(status);
  const now = useNow();
  const cwd = state.context?.cwd ?? "";
  const name = cwd ? folderName(cwd) : "Starting…";
  const sessions: SessionEntry[] = [
    {
      id: SESSION_ID,
      name,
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
      waiting={queue.length}
      selected={selected}
      onSelect={setSelected}
      onNext={next}
      footer={[footerState(state), "1 session"]}
    >
      {selected === NEEDS_YOU && (
        <NeedsYou
          queue={queue}
          open={openCard}
          onOpen={setOpenCard}
          answer={(item, a: CardAnswer) =>
            needsYou().answer(item.sessionId, { type: "answer", id: item.card.id, answer: a })
          }
          sessionName={(id) => (id === SESSION_ID ? name : `Session ${id}`)}
        />
      )}
      {/* The session's view stays mounted behind Needs you, so its chat and screens keep their state. */}
      <div ref={host} className="kd-window-stage" hidden={selected === NEEDS_YOU} />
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
