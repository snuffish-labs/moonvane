// What ⌘Q asks while sessions are busy (boards QA-asks and QA-waits): a dialog with how each goes on in the next build,
// and a strip under the title bar for as long as MoonVane waits for them.

import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { type KeyboardEvent, useRef, useSyncExternalStore } from "react";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import type { QuitAnswer, QuitSession, Quitting } from "../../shared/quitting.js";
import { awaited } from "../../shared/still-runs.js";
import { Button } from "../../ui/components/Button.js";
import { bridge } from "../bridge.js";
import { agentsAtWork } from "../chat/agents.js";
import { phaseOf } from "../chat/ChatLog.js";
import { toolResults } from "../chat/turn.js";
import { errorText } from "../error-text.js";
import { isMac, modKey } from "../keys.js";
import { isStarting, type SessionClientSnapshot } from "../session/session-client.js";
import type { SessionSnapshot, SessionViews } from "../session/session-views.js";
import { counted, nameOf } from "./sessions.js";
import "./quit-view.css";

type Busy = QuitSession & { name: string; background?: SessionInfo["background"] | undefined };

/** What a session is doing, and how it goes on when MoonVane quits and leaves it running. */
export function goesOnWords(session: Omit<Busy, "id" | "name">, snap: SessionClientSnapshot): string {
  const { allowed, asks, background } = session;
  const { state, messages } = snap;
  // The others wait for your Send, there too.
  const queue = snap.queue.filter((q) => !q.held);
  const agents = agentsAtWork(state.subagents);
  const does = () => {
    if (state.busy) return `${phaseOf(messages, toolResults(messages), 0)}. It goes on.`;
    if (agents > 0)
      return agents === 1 ? "A subagent works on. It goes on." : `${agents} subagents work on. They go on.`;
    if (isStarting(state)) return "Starting. It goes on.";
    // Moving to the next build ends it, and nothing else holds that up.
    if (awaited(background).length === 0) return "A server it started still runs. It stops once you are back.";
    return "Something it started still runs. It goes on.";
  };
  const words = () => {
    if (allowed && "runs" in allowed) return `You just allowed ${allowed.runs}. It runs to its end.`;
    // Quitting stops a start that is under way, and gives its card back.
    if (allowed)
      return `You just let it start ${counted(allowed.starts, "session")}. ${allowed.starts === 1 ? "It starts" : "They start"} now, or the card is back when you are.`;
    if (asks) return "Waits for your answer. The question is still there when you are back.";
    return does();
  };
  const waiting =
    queue.length === 0
      ? ""
      : `Your ${queue.length === 1 ? "message that waits goes" : `${queue.length} messages that wait go`} in once you are back.`;
  return [words(), waiting].filter(Boolean).join(" ");
}

interface QuitViewProps {
  quitting: Quitting;
  views: Pick<SessionViews, "client">;
  sessions: readonly SessionSnapshot[];
  notice: (text: string) => void;
}

export function QuitView({ quitting, views, sessions, notice }: QuitViewProps) {
  const answer = (to: QuitAnswer) =>
    void bridge()
      .quit.answer(to)
      .catch((err: unknown) => notice(`Couldn't answer whether to quit: ${errorText(err)}`));
  // One that was archived meanwhile is gone from the list before main counts again.
  const busy = quitting.sessions.flatMap((s) => {
    const info = sessions.find((l) => l.info.id === s.id)?.info;
    return info ? [{ ...s, name: nameOf(info), background: info.background }] : [];
  });
  const count = Math.max(busy.length, 1);
  if (quitting.phase === "waits") {
    const asking = busy.filter((s) => s.asks && !s.allowed).map((s) => s.name);
    return (
      <div className="kd-quit-waits" role="status">
        <p>
          <strong>MoonVane quits when {count === 1 ? "a session is" : `${count} sessions are`} done.</strong>
          {asking.length > 0 && ` ${asking.join(" and ")} ${asking.length === 1 ? "waits" : "wait"} for your answer.`}
        </p>
        <Button variant="quiet" onClick={() => answer("stay")}>
          Don't quit
        </Button>
        <Button variant="secondary" onClick={() => answer("now")}>
          Quit now
        </Button>
      </div>
    );
  }
  return <Asks busy={busy} count={count} views={views} answer={answer} />;
}

/** What a key in the dialog answers; null for one that isn't its own. */
function answerOn({ key, metaKey, ctrlKey, altKey }: KeyboardEvent): QuitAnswer | null {
  if (metaKey || ctrlKey) return key === "q" ? "now" : null;
  if (key === "Enter") return "leave";
  return key.toLowerCase() === "d" && !altKey ? "later" : null;
}

function Asks(props: {
  busy: readonly Busy[];
  count: number;
  views: Pick<SessionViews, "client">;
  answer: (to: QuitAnswer) => void;
}) {
  const { busy, count, views, answer } = props;
  const body = useRef<HTMLDivElement>(null);
  const title = `Quit while ${count === 1 ? "a session is" : `${count} sessions are`} busy?`;
  // The window behind it has keys of its own. On Windows no menu has ⌘Q, so it is the dialog's here.
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.repeat) return;
    const to = answerOn(e);
    if (to === null || (to === "leave" && e.target instanceof HTMLButtonElement)) return;
    e.preventDefault();
    answer(to);
  };
  return (
    <Dialog open onOpenChange={(next) => !next && answer("stay")}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent
        className="kd-sheet kd-quit"
        aria-label={title}
        initialFocus=".kd-quit .kd-sheet-body"
        onKeyDown={onKeyDown}
      >
        <div className="kd-sheet-body" ref={body} tabIndex={-1}>
          <h2 className="kd-sheet-title">{title}</h2>
          <ul className="kd-quit-list">
            {busy.map((s) => (
              <li key={s.id}>
                <strong>{s.name}</strong>
                <GoesOn session={s} client={views.client(s.id)} />
              </li>
            ))}
          </ul>
          <p className="kd-quit-until">
            Start MoonVane again within 10 minutes, or {count === 1 ? "it stops" : "they stop"}.
          </p>
        </div>
        <footer className="kd-sheet-actions">
          <Button variant="quiet" kbd="Esc" onClick={() => answer("stay")}>
            Cancel
          </Button>
          <Button variant="secondary" kbd={modKey(isMac(), "Q")} onClick={() => answer("now")}>
            Quit now
          </Button>
          <Button variant="secondary" kbd="D" onClick={() => answer("later")}>
            Quit when {count === 1 ? "it is" : "they are"} done
          </Button>
          <Button variant="primary" kbd="↵" onClick={() => answer("leave")}>
            Quit, {count === 1 ? "it goes" : "they go"} on
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
}

function GoesOn({ session, client }: { session: Busy; client: ReturnType<SessionViews["client"]> }) {
  return <span>{goesOnWords(session, useSyncExternalStore(client.subscribe, client.getSnapshot))}</span>;
}
