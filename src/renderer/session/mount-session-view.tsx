// Native mountSessionView: renders MoonVane's session view + Starting overlay for one SessionClient into a stage node.

import type { ImageInput } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { StrictMode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { Button } from "../../ui/components/Button.js";
import { bridge } from "../bridge.js";
import { useAttachments } from "../chat/images.js";
import { type SurfaceLinks, SurfaceLinksContext } from "../chat/surface-links.js";
import { parseSurfaceChatMessage } from "../chat/UserMessage.js";
import { type SurfaceWorkers, SurfaceWorkersContext } from "../surface/SectionWorker.js";
import { SourceReviewContext } from "../surface/source-review-context.js";
import { uncoverChat, useCoversChat } from "../window/maximize.js";
import { InlineSurfaceList, SurfaceStage } from "./SurfaceStage.js";
import { bashCommand, type SessionClient } from "./session-client.js";
import { useSourceReview } from "./source-review.js";
import { dispatchSurfaceCommand, onSurfaceCommand, type SurfaceCommand } from "./surface-commands.js";
import type { ChatSlot, SessionViewHandle, StartingSlot } from "./types.js";
import "./surface-stage.css";

function extractText(m: UIMessage): string {
  return m.parts
    .map((p) => (p.type === "text" ? p.content : ""))
    .join("")
    .trim();
}

const imagesOf = (m: UIMessage): ImageInput[] =>
  m.parts.flatMap((p) =>
    p.type === "image" && p.source.type === "data" ? [{ mimeType: p.source.mimeType, data: p.source.value }] : [],
  );

function formatContextLine(client: SessionClient): string {
  const ctx = client.getSnapshot().state.context;
  if (!ctx) return "";
  if (ctx.forkOf) return `${ctx.cwd} · fork of ${ctx.forkOf.slice(0, 8)}`;
  if (ctx.sessionId) return `${ctx.cwd} · session ${ctx.sessionId.slice(0, 8)}`;
  return `${ctx.cwd} · new session`;
}

function handleSessionSurfaceCommand(
  cmd: SurfaceCommand,
  client: SessionClient,
  setStageHidden: (update: boolean | ((prev: boolean) => boolean)) => void,
  toggleMaximized: () => void,
): void {
  if (cmd.kind === "toggle-stage") {
    setStageHidden((prev) => !prev);
  } else if (cmd.kind === "maximize-stage") {
    toggleMaximized();
  } else if (cmd.kind === "show-stage") {
    setStageHidden(false);
  } else if (cmd.kind === "show-surface") {
    client.surfaces.select(cmd.id);
    setStageHidden(false);
  } else if (cmd.kind === "next-surface") {
    const snap = client.surfaces.getSnapshot();
    if (snap.stage.length === 0) return;
    const idx = snap.stage.findIndex((s) => s.id === snap.activeId);
    const next = snap.stage[(idx + 1) % snap.stage.length];
    if (next) client.surfaces.select(next.id);
    setStageHidden(false);
  } else if (cmd.kind === "pin") {
    const { activeId } = client.surfaces.getSnapshot();
    if (!activeId) return;
    client.surfaces.pin(activeId);
    setStageHidden(false);
  } else if (cmd.kind === "unpin") {
    const { activePinnedId } = client.surfaces.getSnapshot();
    if (!activePinnedId) return;
    client.surfaces.unpin(activePinnedId);
    setStageHidden(false);
  }
}

function MountedSession({
  sessionId,
  client,
  chat,
  starting,
  visible,
  onReview,
  cwd,
  onReopenSurface,
}: {
  sessionId: string;
  client: SessionClient;
  chat: ChatSlot;
  starting: StartingSlot;
  visible: boolean;
  onReview: (path?: string) => void;
  cwd: string | undefined;
  onReopenSurface: ((message: string) => Promise<void>) | undefined;
}) {
  const snap = useSyncExternalStore(client.subscribe, client.getSnapshot);
  const surfaceSnap = useSyncExternalStore(client.surfaces.subscribe, client.surfaces.getSnapshot);
  const [draft, setDraft] = useState("");
  const [attachError, setAttachError] = useState<string | null>(null);
  const attachments = useAttachments(setAttachError);
  const [stageRatio, setStageRatio] = useState(42);
  const [stageHidden, setStageHidden] = useState(false);
  const [stageMaximized, setStageMaximized] = useState(false);
  const [focusSignal, setFocusSignal] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const stagePaneRef = useRef<HTMLDivElement>(null);

  const hasStageContent =
    surfaceSnap.stage.length > 0 || surfaceSnap.pinned.length > 0 || surfaceSnap.streaming !== null;
  const showStage = hasStageContent && !stageHidden;
  // Over the chat, which stays mounted: a half-written message is still there on Restore.
  const maximized = showStage && stageMaximized;
  const toggleMaximized = useCallback(() => setStageMaximized((prev) => !prev), []);
  useCoversChat(maximized && visible, stagePaneRef, toggleMaximized);

  // A stage that closes or hides gives the chat back, and comes back beside it.
  useEffect(() => {
    if (!showStage) setStageMaximized(false);
  }, [showStage]);

  useEffect(() => {
    if (surfaceSnap.waitingCount > 0 || surfaceSnap.streaming !== null) setStageHidden(false);
  }, [surfaceSnap.waitingCount, surfaceSnap.streaming]);

  useEffect(
    () =>
      onSurfaceCommand(sessionId, (cmd) => handleSessionSurfaceCommand(cmd, client, setStageHidden, toggleMaximized)),
    [sessionId, client, toggleMaximized],
  );

  // Focus composer on Mod+L and interrupt on Mod+. when this session view is visible.
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      if (e.key.toLowerCase() === "l" && !e.shiftKey) {
        e.preventDefault();
        uncoverChat();
        setFocusSignal((n) => n + 1);
      } else if (e.key === "." && !e.shiftKey && snap.state.busy) {
        e.preventDefault();
        client.send({ type: "interrupt" });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, snap.state.busy, client]);

  const history = useMemo(() => {
    const out: string[] = [];
    for (const m of snap.messages) {
      if (m.role !== "user") continue;
      const text = extractText(m);
      // A click or reply on a surface is DSL the user never wrote.
      if (!text || parseSurfaceChatMessage(text)) continue;
      if (out[out.length - 1] !== text) out.push(text);
    }
    return out;
  }, [snap.messages]);

  const live = snap.state.connected && !snap.state.stopped;
  const working = snap.state.busy && snap.state.cards.length === 0 && surfaceSnap.waitingCount === 0;

  const sendMessage = useCallback(
    (text: string) => {
      setAttachError(null);
      const command = bashCommand(text);
      if (command !== null && attachments.attachments.length === 0) {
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

  const hostActions = useMemo(
    () => ({
      onReview: () => onReview(),
      onOpenFile: (path: string, line: number | null) => bridge().review.open(sessionId, path, line),
      onRefresh: (id: string) => client.sendSurfaceRefresh(id),
    }),
    [onReview, sessionId, client],
  );

  const surfaceLinks = useMemo(
    (): SurfaceLinks => ({
      open: new Set([...surfaceSnap.stage, ...surfaceSnap.pinned].map((s) => s.id)),
      show: (id) => dispatchSurfaceCommand({ kind: "show-surface", id }, sessionId),
    }),
    [sessionId, surfaceSnap.stage, surfaceSnap.pinned],
  );

  const list = snap.state.subagents;
  const subagents = useMemo(
    (): SurfaceWorkers => ({
      list,
      stop: live ? (id) => client.send({ type: "stop-subagent", id }) : undefined,
      note: (id, text, pins) => client.send({ type: "subagent-note", id, text, pins }),
    }),
    [client, list, live],
  );
  const sourceReview = useSourceReview(
    sessionId,
    [...surfaceSnap.open, ...surfaceSnap.inlineHistory],
    { cwd: snap.state.context?.cwd, busy: snap.state.busy },
    onReview,
  );

  const showStarting = !snap.state.started && snap.state.cards.length === 0 && !snap.state.stopped;
  // The message box is inert under the starting state, so it can't take the view's focus; it gets it once that lifts,
  // unless the user has put focus somewhere else meanwhile.
  const wasStarting = useRef(showStarting);
  useEffect(() => {
    const lifted = wasStarting.current && !showStarting;
    wasStarting.current = showStarting;
    const at = document.activeElement;
    const idle = !at || at === document.body || at.contains(containerRef.current);
    if (lifted && visible && idle) setFocusSignal((n) => n + 1);
  }, [showStarting, visible]);

  return (
    <SourceReviewContext.Provider value={sourceReview}>
      <SurfaceWorkersContext.Provider value={subagents}>
        <div className="kd-session-view" style={{ "--kd-stage-width": `${stageRatio}%` } as React.CSSProperties}>
          {/* inert: no clicks, focus or keys reach the chat or the stage until Claude Code is ready. */}
          <div ref={containerRef} className="kd-session-split" inert={showStarting}>
            <div className="kd-session-chat" hidden={maximized}>
              {hasStageContent && stageHidden && (
                <div className="kd-stage-hidden">
                  <Button variant="quiet" onClick={() => setStageHidden(false)}>
                    Show stage
                  </Button>
                </div>
              )}
              <SurfaceLinksContext.Provider value={surfaceLinks}>
                {chat({
                  inlineSurfaces: (
                    <InlineSurfaceList
                      store={client.surfaces}
                      onReply={(id, _reply, dslText) => client.sendSurfaceReply(id, dslText)}
                      onAction={(id, action, payload, ui) => client.sendSurfaceAction(id, action, payload, ui)}
                      hostActions={hostActions}
                    />
                  ),
                  messages: snap.messages,
                  busy: snap.state.busy,
                  working,
                  live,
                  loaded: snap.state.threadId !== "",
                  visible,
                  stopped: snap.state.stopped,
                  draft,
                  setDraft,
                  send: sendMessage,
                  stop: () => client.send({ type: "interrupt" }),
                  rewind:
                    live && !snap.state.busy
                      ? (m) => {
                          client.send({ type: "rewind", messageId: m.id });
                          // A click or reply on a surface is DSL the user never wrote, so there is nothing to edit.
                          if (parseSurfaceChatMessage(extractText(m))) return;
                          // A stored message has only a placeholder for each image.
                          const words = m.parts.filter((p) => p.type !== "text" || p.content !== "[image]");
                          setDraft(extractText({ ...m, parts: words }));
                          attachments.restore(imagesOf(m));
                        }
                      : undefined,
                  errors: [attachError, snap.state.error].filter((e) => e !== null),
                  commands: snap.state.commands,
                  history,
                  queued: snap.queue.map((q) => ({ id: q.id, text: q.text })),
                  sendQueuedNow: (id) => client.sendQueuedNow(id),
                  attachments: attachments.attachments,
                  attach: (files) => {
                    setAttachError(null);
                    void attachments.attach(files);
                  },
                  removeAttachment: (id) => {
                    setAttachError(null);
                    attachments.remove(id);
                  },
                  replaceAttachment: (id, file) => {
                    setAttachError(null);
                    void attachments.replace(id, file);
                  },
                  focusSignal,
                  cards: snap.state.cards,
                  answer: (id, answer) => client.send({ type: "answer", id, answer }),
                  subagents: { ...subagents, noteSent: snap.state.noteSent, overlay: (children) => children },
                })}
              </SurfaceLinksContext.Provider>
            </div>

            {showStage && (
              <>
                <button
                  type="button"
                  className="kd-session-splitter"
                  aria-label="Resize surface stage"
                  hidden={maximized}
                  onPointerDown={startResize}
                />
                <div
                  ref={stagePaneRef}
                  className="kd-session-stage-pane"
                  tabIndex={-1}
                  data-maximized={maximized || undefined}
                >
                  <SurfaceStage
                    store={client.surfaces}
                    sessionId={sessionId}
                    cwd={cwd}
                    onReopen={onReopenSurface}
                    onReply={(id, _reply, dslText) => client.sendSurfaceReply(id, dslText)}
                    onAction={(id, action, payload, ui) => client.sendSurfaceAction(id, action, payload, ui)}
                    hostActions={hostActions}
                    maximized={maximized}
                    onMaximize={toggleMaximized}
                    onClose={() => setStageHidden(true)}
                  />
                </div>
              </>
            )}
          </div>

          {showStarting && (
            <div className="kd-session-starting">
              {starting({
                failed: snap.state.auth === "failed",
                connected: snap.state.connected,
                projectSettings: snap.state.projectSettings,
                ready: snap.state.auth === "subscription",
                context: formatContextLine(client),
                error: snap.state.authError,
                sessionKey: snap.state.threadId,
              })}
            </div>
          )}
        </div>
      </SurfaceWorkersContext.Provider>
    </SourceReviewContext.Provider>
  );
}

/** Mounts MoonVane's native session view (ChatColumn + SurfaceStage + Starting overlay) into `el`. */
export function mountSessionView(
  el: HTMLElement,
  client: SessionClient,
  chat: ChatSlot,
  starting: StartingSlot,
  onReview: (path?: string) => void = () => undefined,
  /** The session's folder as main lists it: the session's own word for it has symlinks resolved, and main refuses that. */
  cwd?: string,
  onReopenSurface?: (message: string) => Promise<void>,
): SessionViewHandle {
  const root = createRoot(el);
  const sessionId = el.dataset.session ?? "";
  let visible = true;

  const render = () =>
    root.render(
      <StrictMode>
        <MountedSession
          sessionId={sessionId}
          client={client}
          chat={chat}
          starting={starting}
          visible={visible}
          onReview={onReview}
          cwd={cwd}
          onReopenSurface={onReopenSurface}
        />
      </StrictMode>,
    );

  render();

  return {
    show(next) {
      if (next === visible) return;
      visible = next;
      render();
    },
    unmount() {
      root.unmount();
    },
  };
}
