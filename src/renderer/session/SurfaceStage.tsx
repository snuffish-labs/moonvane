// SurfaceStage & InlineSurfaceList: renders a session's open DSL surfaces (committed or streaming).

import type { SurfaceSnapshotItem } from "@kladler/core";
import type { JsonObject, JsonValue, SurfaceReply } from "@kladler/dsl";
import { useState, useSyncExternalStore } from "react";
import { Button } from "../../ui/components/Button.js";
import type { HostActionVerb } from "../surface/primitives.js";
import { SurfaceRenderer } from "../surface/SurfaceRenderer.js";
import { dispatchHostAction, type HostActionHandlers } from "./host-actions.js";
import { STREAMING_TAB_ID, type StreamingSurfacePreview, type SurfaceStore } from "./surface-store.js";
import "./surface-stage.css";

export type SurfaceCallbacks = {
  /** Sends a blocking surface reply back to the session host. */
  onReply: (id: string, reply: SurfaceReply, dslText: string) => void;
  /** Sends a live `emit(...)` action back to the session host. */
  onAction: (id: string, action: string, payload: JsonValue | undefined, ui: JsonObject) => void;
  /** Allow-listed host action handlers (`open-file`, `open-review`, `copy`). */
  hostActions?: Omit<HostActionHandlers, "onError">;
};

export type SurfaceStageProps = SurfaceCallbacks & {
  store: SurfaceStore;
  /** Optional close callback when the user hides the stage pane. */
  onClose?: () => void;
};

function formatAsker(item: SurfaceSnapshotItem): string {
  return item.asker.kind === "subagent" ? `Subagent · ${item.asker.label ?? item.asker.id ?? "worker"}` : "Main";
}

function StageSwitcher({
  surfaces,
  streaming,
  activeId,
  onSelect,
}: {
  surfaces: readonly SurfaceSnapshotItem[];
  streaming: StreamingSurfacePreview | null;
  activeId: string | null;
  onSelect: (id: string) => void;
}) {
  const showStreamingTab = streaming !== null && streaming.slot !== "inline";
  const tabCount = surfaces.length + (showStreamingTab ? 1 : 0);
  if (tabCount <= 1) return null;
  return (
    <div className="kd-stage-strip" role="tablist" aria-label="Open surfaces">
      {surfaces.map((s) => (
        <button
          key={s.id}
          type="button"
          role="tab"
          aria-selected={s.id === activeId}
          className="kd-stage-tab"
          onClick={() => onSelect(s.id)}
        >
          <span>{s.summary.title || s.id}</span>
          {s.summary.confidence && <span className="kd-surf-badge">{s.summary.confidence}</span>}
        </button>
      ))}
      {showStreamingTab && (
        <button
          key={STREAMING_TAB_ID}
          type="button"
          role="tab"
          aria-selected={activeId === STREAMING_TAB_ID}
          className="kd-stage-tab kd-stage-tab-streaming"
          onClick={() => onSelect(STREAMING_TAB_ID)}
        >
          <span>{streaming.title || streaming.surfaceId || "Streaming…"}</span>
          <span className="kd-surf-badge">live</span>
        </button>
      )}
    </div>
  );
}

function ActiveStageSurface({
  active,
  onReply,
  onAction,
  onHostAction,
  onClose,
}: {
  active: SurfaceSnapshotItem;
  onReply: SurfaceCallbacks["onReply"];
  onAction: SurfaceCallbacks["onAction"];
  onHostAction: (verb: HostActionVerb, args: JsonValue[]) => void;
  onClose?: () => void;
}) {
  return (
    <>
      <div className="kd-stage-meta">
        <span>
          {formatAsker(active)}
          {active.summary.confidence ? ` · ${active.summary.confidence} confidence` : ""}
          {active.rev > 1 ? ` · rev ${active.rev}` : ""}
        </span>
        {onClose && (
          <Button variant="quiet" onClick={onClose}>
            Hide stage
          </Button>
        )}
      </div>
      <SurfaceRenderer
        key={active.id}
        surface={active.surface}
        data={active.data}
        previousSurface={active.previousSurface ?? null}
        onReply={(reply, dslText) => onReply(active.id, reply, dslText)}
        onAction={(name, payload, ui) => onAction(active.id, name, payload, ui)}
        onHostAction={onHostAction}
      />
    </>
  );
}

function StreamingStagePreview({
  streaming,
  onHostAction,
}: {
  streaming: StreamingSurfacePreview;
  onHostAction: (verb: HostActionVerb, args: JsonValue[]) => void;
}) {
  return (
    <>
      <div className="kd-stage-streaming" role="status">
        <span>Streaming surface preview…</span>
      </div>
      <SurfaceRenderer
        key={streaming.surfaceId ?? streaming.toolCallId}
        dsl={streaming.dsl}
        streaming
        data={streaming.data}
        onHostAction={onHostAction}
      />
    </>
  );
}

/** Main stage pane for a session's `stage` and `pane` surfaces plus progressive streaming previews. */
export function SurfaceStage({ store, onReply, onAction, hostActions, onClose }: SurfaceStageProps) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [actionError, setActionError] = useState<string | null>(null);

  const onHostAction = (verb: HostActionVerb, args: JsonValue[]) => {
    setActionError(null);
    dispatchHostAction(verb, args, { ...hostActions, onError: setActionError });
  };

  const stageStreaming = snap.streaming && snap.streaming.slot !== "inline" ? snap.streaming : null;
  const viewingStreaming = stageStreaming !== null && (snap.activeId === STREAMING_TAB_ID || snap.stage.length === 0);
  const active = viewingStreaming ? null : (snap.stage.find((s) => s.id === snap.activeId) ?? snap.stage[0] ?? null);

  return (
    <section className="kd-stage" aria-label="Surface stage">
      <StageSwitcher
        surfaces={snap.stage}
        streaming={stageStreaming}
        activeId={snap.activeId}
        onSelect={(id) => store.select(id)}
      />

      {actionError && (
        <p className="kd-stage-alert" role="alert">
          {actionError}
        </p>
      )}

      {viewingStreaming && stageStreaming ? (
        <StreamingStagePreview streaming={stageStreaming} onHostAction={onHostAction} />
      ) : active ? (
        <ActiveStageSurface
          active={active}
          onReply={onReply}
          onAction={onAction}
          onHostAction={onHostAction}
          {...(onClose ? { onClose } : {})}
        />
      ) : (
        <div className="kd-stage-empty">
          <span>No active surface. When Claude opens a decision, mockup, or live dashboard, it renders here.</span>
          {snap.history[0] && (
            <span>
              Last closed: {snap.history[0].title} ({snap.history[0].status})
            </span>
          )}
        </div>
      )}
    </section>
  );
}

/** Renders open `slot="inline"` surfaces directly inside the chat column. */
export function InlineSurfaceList({
  store,
  onReply,
  onAction,
  hostActions,
}: SurfaceCallbacks & { store: SurfaceStore }) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [actionError, setActionError] = useState<string | null>(null);
  const inlineStreaming = snap.streaming && snap.streaming.slot === "inline" ? snap.streaming : null;
  if (snap.inline.length === 0 && !inlineStreaming) return null;

  const onHostAction = (verb: HostActionVerb, args: JsonValue[]) => {
    setActionError(null);
    dispatchHostAction(verb, args, { ...hostActions, onError: setActionError });
  };

  return (
    <div className="kd-inline-surfaces">
      {actionError && (
        <p className="kd-stage-alert" role="alert">
          {actionError}
        </p>
      )}
      {snap.inline.map((item) => (
        <SurfaceRenderer
          key={item.id}
          surface={item.surface}
          data={item.data}
          previousSurface={item.previousSurface ?? null}
          onReply={(reply, dslText) => onReply(item.id, reply, dslText)}
          onAction={(name, payload, ui) => onAction(item.id, name, payload, ui)}
          onHostAction={onHostAction}
        />
      ))}
      {inlineStreaming && (
        <SurfaceRenderer
          key={inlineStreaming.surfaceId ?? inlineStreaming.toolCallId}
          dsl={inlineStreaming.dsl}
          streaming
          data={inlineStreaming.data}
          onHostAction={onHostAction}
        />
      )}
    </div>
  );
}
