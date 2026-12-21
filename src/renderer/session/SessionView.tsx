// Native MoonVane SessionView: combines ChatColumn (with inline surfaces) and a resizable SurfaceStage pane.

import type { CardAnswer, ImageInput } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { HandoffLink } from "../../handoffs.js";
import type { PhaseDone } from "../../phase-checks.js";
import { ChatColumn } from "../chat/ChatColumn.js";
import { useAttachments } from "../chat/images.js";
import { InlineSurfaceList, SurfaceStage } from "./SurfaceStage.js";
import type { SessionClient } from "./session-client.js";
import { onSurfaceCommand, type SurfaceCommand } from "./surface-commands.js";
import "./surface-stage.css";

const STARTERS: [string, string][] = [
  ["Explore layout options", "Compare two layout directions for "],
  ["Map this folder", "Explain how this directory is structured"],
  ["Help me debug", "Help me trace why "],
];

function extractText(m: UIMessage): string {
  return m.parts
    .map((p) => (p.type === "text" ? p.content : ""))
    .join("")
    .trim();
}

function handleSessionSurfaceCommand(
  cmd: SurfaceCommand,
  client: SessionClient,
  setStageHidden: (update: boolean | ((prev: boolean) => boolean)) => void,
): void {
  if (cmd.kind === "toggle-stage") {
    setStageHidden((prev) => !prev);
  } else if (cmd.kind === "show-stage") {
    setStageHidden(false);
  } else if (cmd.kind === "next-surface") {
    const snap = client.surfaces.getSnapshot();
    if (snap.stage.length === 0) return;
    const idx = snap.stage.findIndex((s) => s.id === snap.activeId);
    const next = snap.stage[(idx + 1) % snap.stage.length];
    if (next) client.surfaces.select(next.id);
    setStageHidden(false);
  } else if (cmd.kind === "toggle-pin") {
    const snap = client.surfaces.getSnapshot();
    const targetId =
      (snap.activeId && snap.stage.some((s) => s.id === snap.activeId) ? snap.activeId : snap.stage[0]?.id) ??
      snap.activePinnedId ??
      snap.pinned[0]?.id;
    if (targetId) {
      client.surfaces.togglePin(targetId);
      setStageHidden(false);
    }
  }
}

export type SessionViewProps = {
  sessionId: string;
  client: SessionClient;
  onReview: () => void;
  handoff?: HandoffLink;
  onOpenHandoff: () => void;
  askPhase: (question: string) => Promise<string>;
  watchPhases: (fn: (done: PhaseDone | null) => void) => () => void;
  onWriteHandoff: () => void;
  onItsOwn: boolean;
  onStop: (edit: boolean) => void;
  onOpenFile?: (path: string, line: number | null) => Promise<void> | void;
  /** The starting state, laid over the chat and the stage while the session connects. */
  startingOverlay?: ReactNode;
};

/** Native MoonVane session view with resizable split between ChatColumn and SurfaceStage. */
export function SessionView({
  sessionId,
  client,
  onReview,
  handoff,
  onOpenHandoff,
  askPhase,
  watchPhases,
  onWriteHandoff,
  onItsOwn,
  onStop,
  onOpenFile,
  startingOverlay,
}: SessionViewProps) {
  const snap = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const surfaceSnap = useSyncExternalStore(client.surfaces.subscribe, client.surfaces.getSnapshot);
  const [draft, setDraft] = useState("");
  const [attachError, setAttachError] = useState<string | null>(null);
  const attachments = useAttachments(setAttachError);
  const [stageRatio, setStageRatio] = useState(52);
  const [stageHidden, setStageHidden] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const hasStageContent =
    surfaceSnap.stage.length > 0 || surfaceSnap.pinned.length > 0 || surfaceSnap.streaming !== null;
  const showStage = hasStageContent && !stageHidden;

  // Automatically reveal the stage when a new blocking surface or streaming preview arrives.
  useEffect(() => {
    if (surfaceSnap.waitingCount > 0 || surfaceSnap.streaming !== null) {
      setStageHidden(false);
    }
  }, [surfaceSnap.waitingCount, surfaceSnap.streaming]);

  useEffect(
    () => onSurfaceCommand(sessionId, (cmd) => handleSessionSurfaceCommand(cmd, client, setStageHidden)),
    [sessionId, client],
  );

  const history = useMemo(() => {
    const out: string[] = [];
    for (const m of snap.messages) {
      if (m.role !== "user") continue;
      const text = extractText(m);
      if (text && out[out.length - 1] !== text) out.push(text);
    }
    return out;
  }, [snap.messages]);

  const live = snap.state.connected && !snap.state.stopped;
  const working = snap.state.busy && snap.state.cards.length === 0 && surfaceSnap.waitingCount === 0;

  const sendMessage = useCallback(
    (text: string) => {
      setAttachError(null);
      const bash = /^\s*!([\s\S]*)$/.exec(text);
      if (bash && attachments.attachments.length === 0) {
        const command = (bash[1] ?? "").trim();
        if (command) {
          client.send({ type: "bash", command });
          setDraft("");
        }
        return;
      }
      const images: ImageInput[] = attachments.take().map((a) => ({ mimeType: a.mimeType, data: a.data }));
      client.sendChat(text, images);
      setDraft("");
    },
    [attachments, client],
  );

  const startResize = useCallback((e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    const root = containerRef.current;
    if (!root) return;
    const onMove = (ev: PointerEvent) => {
      const rect = root.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((rect.right - ev.clientX) / rect.width) * 100;
      setStageRatio(Math.min(75, Math.max(28, Math.round(pct))));
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }, []);

  const answerCard = useCallback(
    (id: string, answer: CardAnswer) => client.send({ type: "answer", id, answer }),
    [client],
  );
  const hostActions = useMemo(() => ({ onReview, ...(onOpenFile ? { onOpenFile } : {}) }), [onReview, onOpenFile]);

  const stageStyle = { "--kd-stage-width": `${stageRatio}%` } as CSSProperties;

  const inlineSurfaces = (
    <InlineSurfaceList
      store={client.surfaces}
      onReply={(id, _reply, dslText) => client.sendSurfaceReply(id, dslText)}
      onAction={(id, action, payload, ui) => client.sendSurfaceAction(id, action, payload, ui)}
      hostActions={hostActions}
    />
  );

  return (
    <div className="kd-session-view" style={stageStyle}>
      {/* inert: no clicks, focus or keys reach the chat or the stage until Claude Code is ready. */}
      <div ref={containerRef} className="kd-session-split" inert={Boolean(startingOverlay)}>
        <div className="kd-session-chat">
          {attachError && (
            <p className="kd-stage-alert" role="alert">
              {attachError}
            </p>
          )}
          <ChatColumn
            sessionId={sessionId}
            inlineSurfaces={inlineSurfaces}
            messages={snap.messages}
            busy={snap.state.busy}
            working={working}
            live={live}
            draft={draft}
            setDraft={setDraft}
            send={sendMessage}
            stop={() => client.send({ type: "interrupt" })}
            rewind={
              live && !snap.state.busy
                ? (m) => {
                    client.send({ type: "rewind", messageId: m.id });
                    setDraft(extractText(m));
                  }
                : undefined
            }
            commands={snap.state.commands}
            history={history}
            queued={snap.queue.map((q) => ({ id: q.id, text: q.text }))}
            sendQueuedNow={(id) => client.sendQueuedNow(id)}
            attachments={attachments.attachments}
            attach={(files) => void attachments.attach(files)}
            removeAttachment={attachments.remove}
            replaceAttachment={(id, file) => void attachments.replace(id, file)}
            focusSignal={0}
            starters={STARTERS}
            cards={snap.state.cards}
            answer={answerCard}
            subagents={{
              list: snap.state.subagents,
              stop: live ? (id) => client.send({ type: "stop-subagent", id }) : undefined,
              note: (id, text, pins) => client.send({ type: "subagent-note", id, text, pins }),
              noteSent: snap.state.noteSent,
              overlay: (children) => children,
            }}
            onReview={onReview}
            handoff={handoff}
            onOpenHandoff={onOpenHandoff}
            askPhase={askPhase}
            watchPhases={watchPhases}
            onWriteHandoff={onWriteHandoff}
            onItsOwn={onItsOwn}
            onStop={onStop}
            {...(onOpenFile ? { onOpenFile } : {})}
          />
        </div>

        {showStage && (
          <>
            <button
              type="button"
              className="kd-session-splitter"
              aria-label="Resize surface stage"
              onPointerDown={startResize}
            />
            <div className="kd-session-stage-pane">
              <SurfaceStage
                store={client.surfaces}
                sessionId={sessionId}
                onReply={(id, _reply, dslText) => client.sendSurfaceReply(id, dslText)}
                onAction={(id, action, payload, ui) => client.sendSurfaceAction(id, action, payload, ui)}
                hostActions={hostActions}
                onClose={() => setStageHidden(true)}
              />
            </div>
          </>
        )}
      </div>

      {startingOverlay && <div className="kd-session-starting">{startingOverlay}</div>}
    </div>
  );
}
