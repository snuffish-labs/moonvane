// Klådler's renderer (plan 0d4b). It draws the window's chrome (step 2b: title bar, sidebar, footer), Needs you
// (4b), and every session main runs (2a), each shown with vc's session view and Klådler's own chat column in vc's
// chat slot (0d4c2c2).

import type { CardAnswer } from "@kladler/core/protocol";
import { StrictMode, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import "../ui/fonts.js";
import "../ui/tokens.css";
import "../ui/spark.css";
import "../ui/components.css";
import "./chat/chat.css";
import "./window/window.css";
import "./needs-you/needs-you.css";
import type { Waiting } from "../needs-you.js";
import type { SessionInfo } from "../sessions.js";
import { bridge } from "./bridge.js";
import { NeedsYou, shownCard } from "./needs-you/NeedsYou.js";
import { type SessionSnapshot, SessionViews } from "./session-views.js";
import { ageOf, folderName, shortPath } from "./window/sessions.js";
import { NEEDS_YOU, type SessionEntry, Window } from "./window/Window.js";

/** Ages are in whole minutes, so the rows redraw twice a minute. */
const TICK_MS = 30_000;
const mac = navigator.userAgent.includes("Macintosh");

function useNow(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(t);
  }, []);
  return now;
}

/** The footer's word for the shown session: its process may be gone, which its row's Stopped also says. */
function footerState(shown: SessionSnapshot | undefined): string {
  if (!shown || shown.connected) return "Ready";
  return shown.unreachable ? "Can't reach the session" : "Connecting…";
}

/** Every session's open cards, as main's Needs you queue has them. */
function useQueue(): readonly Waiting[] {
  const [queue, setQueue] = useState<readonly Waiting[]>([]);
  useEffect(() => bridge().needsYou.onQueue(setQueue), []);
  return queue;
}

function App({ views }: { views: SessionViews }) {
  const sessions = useSyncExternalStore(views.subscribe, views.getSnapshot);
  const [picked, setPicked] = useState<string | null>(null);
  // What the user picked while it is there; else the first session.
  const there = picked === NEEDS_YOU || sessions.some((s) => s.info.id === picked);
  const selected = there ? picked : (sessions[0]?.info.id ?? null);
  const queue = useQueue();
  const [openCard, setOpenCard] = useState<string | null>(null);
  // The card Needs you shows; none outside it, so ⌘J from a session opens the oldest.
  const showing = selected === NEEDS_YOU ? shownCard(queue, openCard)?.card.id : undefined;
  const next = useCallback(() => {
    void bridge()
      .needsYou.next(showing)
      .then((to) => {
        if (!to) return;
        setOpenCard(to.cardId);
        setPicked(NEEDS_YOU);
      });
  }, [showing]);
  const now = useNow();
  const nameOf = (info: SessionInfo) => folderName(info.cwd);
  const entries: SessionEntry[] = sessions.map((s) => ({
    id: s.info.id,
    name: nameOf(s.info),
    ring: s.ring,
    status: s.status,
    age: ageOf(Math.max(0, now - s.since)),
    path: shortPath(s.info.cwd),
  }));
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (host.current) views.attach(host.current);
  }, [views]);
  useEffect(() => views.show(selected === NEEDS_YOU ? null : selected), [views, selected]);
  const shown = sessions.find((s) => s.info.id === selected);
  return (
    <Window
      mac={mac}
      sessions={entries}
      waiting={queue.length}
      selected={selected}
      onSelect={setPicked}
      onNext={next}
      footer={[footerState(shown), sessions.length === 1 ? "1 session" : `${sessions.length} sessions`]}
    >
      {selected === NEEDS_YOU && (
        <NeedsYou
          queue={queue}
          open={openCard}
          onOpen={setOpenCard}
          answer={(item, a: CardAnswer) =>
            bridge().needsYou.answer(item.sessionId, { type: "answer", id: item.card.id, answer: a })
          }
          sessionName={(id) => {
            const s = sessions.find((x) => x.info.id === id);
            return s ? nameOf(s.info) : `Session ${id}`;
          }}
        />
      )}
      {/* Each session's view stays mounted here, hidden while another or Needs you shows. */}
      <div ref={host} className="kd-window-stage" hidden={selected === NEEDS_YOU} />
    </Window>
  );
}

const root = document.getElementById("root");
if (!root) throw new Error("Klådler's page has no #root");
const views = new SessionViews();
bridge().sessions((list) => views.sync(list));
createRoot(root).render(
  <StrictMode>
    <App views={views} />
  </StrictMode>,
);
