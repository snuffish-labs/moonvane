// SurfaceStage & InlineSurfaceList: renders a session's open DSL surfaces (committed or streaming).

import type { SurfaceSnapshotItem } from "@kladler/core";
import type { JsonObject, JsonValue, SurfaceReply } from "@kladler/dsl";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "../../ui/components/Button.js";
import type { HostActionVerb } from "../surface/primitives.js";
import { SurfaceRenderer } from "../surface/SurfaceRenderer.js";
import { dispatchHostAction, type HostActionHandlers } from "./host-actions.js";
import {
  STREAMING_TAB_ID,
  type StreamingSurfacePreview,
  type SurfaceStore,
  type SurfaceStoreSnapshot,
} from "./surface-store.js";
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
  /** Session id for routing palette / command-line surface actions. */
  sessionId?: string;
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
          <span className="kd-surf-badge">{streaming.committing ? "saving" : "live"}</span>
        </button>
      )}
    </div>
  );
}

function surfaceActivityLabel(pendingAction: string | undefined, patching: boolean): string | null {
  if (patching) return "Updating…";
  if (pendingAction) return `Running ${pendingAction}…`;
  return null;
}

function ActiveStageSurface({
  active,
  patching,
  pendingAction,
  pinned,
  sessionId,
  onReply,
  onAction,
  onHostAction,
  onTogglePin,
  onClose,
}: {
  active: SurfaceSnapshotItem;
  patching: boolean;
  pendingAction?: string | undefined;
  pinned: boolean;
  sessionId?: string | undefined;
  onReply: SurfaceCallbacks["onReply"];
  onAction: SurfaceCallbacks["onAction"];
  onHostAction: (verb: HostActionVerb, args: JsonValue[]) => void;
  onTogglePin: () => void;
  onClose?: (() => void) | undefined;
}) {
  const activity = surfaceActivityLabel(pendingAction, patching);
  return (
    <>
      <div className="kd-stage-meta">
        <span className="kd-stage-meta-info">
          <span>
            {formatAsker(active)}
            {active.summary.confidence ? ` · ${active.summary.confidence} confidence` : ""}
            {active.rev > 1 ? ` · rev ${active.rev}` : ""}
          </span>
          {activity && (
            <span className="kd-stage-updating" role="status">
              {activity}
            </span>
          )}
        </span>
        <span className="kd-stage-meta-actions">
          <Button variant="quiet" onClick={onTogglePin}>
            {pinned ? "Unpin" : "Pin"}
          </Button>
          {onClose && (
            <Button variant="quiet" onClick={onClose}>
              Hide stage
            </Button>
          )}
        </span>
      </div>
      <SurfaceRenderer
        key={active.id}
        surface={active.surface}
        data={active.data}
        previousSurface={active.previousSurface ?? null}
        previousReply={active.previousReply ?? null}
        commandSessionId={sessionId ?? null}
        onReply={(reply, dslText) => onReply(active.id, reply, dslText)}
        onAction={(name, payload, ui) => onAction(active.id, name, payload, ui)}
        onHostAction={onHostAction}
      />
    </>
  );
}

function PinnedSurfaceDock({
  pinned,
  activePinned,
  patching,
  pendingAction,
  collapsed,
  onToggleCollapse,
  onSelect,
  onUnpin,
  onReply,
  onAction,
  onHostAction,
}: {
  pinned: readonly SurfaceSnapshotItem[];
  activePinned: SurfaceSnapshotItem;
  patching: boolean;
  pendingAction?: string | undefined;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelect: (id: string) => void;
  onUnpin: (id: string) => void;
  onReply: SurfaceCallbacks["onReply"];
  onAction: SurfaceCallbacks["onAction"];
  onHostAction: (verb: HostActionVerb, args: JsonValue[]) => void;
}) {
  const activity = surfaceActivityLabel(pendingAction, patching);
  return (
    <section className="kd-stage-dock" aria-label="Pinned surface">
      <div className="kd-stage-dock-header">
        <span className="kd-stage-meta-info">
          <span className="kd-stage-dock-label">Pinned · {activePinned.summary.title || activePinned.id}</span>
          {activePinned.rev > 1 && <span className="kd-stage-dock-rev">rev {activePinned.rev}</span>}
          {activity && (
            <span className="kd-stage-updating" role="status">
              {activity}
            </span>
          )}
        </span>
        <span className="kd-stage-meta-actions">
          <Button variant="quiet" onClick={() => onUnpin(activePinned.id)}>
            Unpin
          </Button>
          <Button variant="quiet" aria-expanded={!collapsed} onClick={onToggleCollapse}>
            {collapsed ? "Expand" : "Collapse"}
          </Button>
        </span>
      </div>
      {!collapsed && pinned.length > 1 && (
        <div className="kd-stage-strip" role="tablist" aria-label="Pinned surfaces">
          {pinned.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={s.id === activePinned.id}
              className="kd-stage-tab"
              onClick={() => onSelect(s.id)}
            >
              <span>{s.summary.title || s.id}</span>
            </button>
          ))}
        </div>
      )}
      {!collapsed && (
        <div className="kd-stage-dock-body">
          <SurfaceRenderer
            key={activePinned.id}
            surface={activePinned.surface}
            data={activePinned.data}
            previousSurface={activePinned.previousSurface ?? null}
            previousReply={activePinned.previousReply ?? null}
            onReply={(reply, dslText) => onReply(activePinned.id, reply, dslText)}
            onAction={(name, payload, ui) => onAction(activePinned.id, name, payload, ui)}
            onHostAction={onHostAction}
          />
        </div>
      )}
    </section>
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
        <span>{streaming.committing ? "Committing surface…" : "Streaming surface preview…"}</span>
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

function resolveStageContent(snap: SurfaceStoreSnapshot) {
  const stageStreaming = snap.streaming && snap.streaming.slot !== "inline" ? snap.streaming : null;
  const viewingStreaming = stageStreaming !== null && (snap.activeId === STREAMING_TAB_ID || snap.stage.length === 0);
  const active = viewingStreaming ? null : (snap.stage.find((s) => s.id === snap.activeId) ?? snap.stage[0] ?? null);
  const activePinned = snap.pinned.find((s) => s.id === snap.activePinnedId) ?? snap.pinned[0] ?? null;
  return { stageStreaming, viewingStreaming, active, activePinned };
}

function useHandoffScrollPreserve(
  stageRef: React.RefObject<HTMLElement | null>,
  viewingStreaming: boolean,
  streamingSurfaceId: string | null,
  activeSurfaceId: string | null,
): void {
  const lastViewRef = useRef<{ kind: "streaming" | "active" | "empty"; id: string | null; scrollTop: number }>({
    kind: "empty",
    id: null,
    scrollTop: 0,
  });

  useLayoutEffect(() => {
    const pane = stageRef.current?.parentElement ?? null;
    const prev = lastViewRef.current;
    const nextKind = viewingStreaming ? "streaming" : activeSurfaceId ? "active" : "empty";
    const nextId = viewingStreaming ? streamingSurfaceId : activeSurfaceId;
    if (pane && prev.kind === "streaming" && nextKind === "active" && prev.id && prev.id === nextId) {
      pane.scrollTop = prev.scrollTop;
    }
    lastViewRef.current = { kind: nextKind, id: nextId, scrollTop: pane?.scrollTop ?? 0 };
    if (!pane || !viewingStreaming) return;
    const onScroll = () => {
      lastViewRef.current.scrollTop = pane.scrollTop;
    };
    pane.addEventListener("scroll", onScroll, { passive: true });
    return () => pane.removeEventListener("scroll", onScroll);
  }, [stageRef, viewingStreaming, streamingSurfaceId, activeSurfaceId]);
}

/** Main stage pane for a session's `stage` surfaces, pinned `pane` dock, and progressive streaming previews. */
export function SurfaceStage({ store, sessionId, onReply, onAction, hostActions, onClose }: SurfaceStageProps) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const stageRef = useRef<HTMLElement>(null);

  const onHostAction = (verb: HostActionVerb, args: JsonValue[]) => {
    setActionError(null);
    dispatchHostAction(verb, args, { ...hostActions, onError: setActionError });
  };

  const { stageStreaming, viewingStreaming, active, activePinned } = resolveStageContent(snap);
  const hasPrimary = Boolean((viewingStreaming && stageStreaming) || active);
  useHandoffScrollPreserve(stageRef, viewingStreaming, stageStreaming?.surfaceId ?? null, active?.id ?? null);

  return (
    <section ref={stageRef} className="kd-stage" aria-label="Surface stage">
      {hasPrimary ? (
        <StageSwitcher
          surfaces={snap.stage}
          streaming={stageStreaming}
          activeId={snap.activeId}
          onSelect={(id) => store.select(id)}
        />
      ) : (
        <StageSwitcher
          surfaces={snap.pinned}
          streaming={null}
          activeId={snap.activePinnedId}
          onSelect={(id) => store.selectPinned(id)}
        />
      )}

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
          patching={snap.patchingIds.has(active.id)}
          pendingAction={snap.pendingActions.get(active.id)}
          pinned={false}
          sessionId={sessionId}
          onReply={onReply}
          onAction={onAction}
          onHostAction={onHostAction}
          onTogglePin={() => store.pin(active.id)}
          onClose={onClose}
        />
      ) : activePinned ? (
        <ActiveStageSurface
          active={activePinned}
          patching={snap.patchingIds.has(activePinned.id)}
          pendingAction={snap.pendingActions.get(activePinned.id)}
          pinned
          sessionId={sessionId}
          onReply={onReply}
          onAction={onAction}
          onHostAction={onHostAction}
          onTogglePin={() => store.unpin(activePinned.id)}
          onClose={onClose}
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

      {hasPrimary && activePinned && (
        <PinnedSurfaceDock
          pinned={snap.pinned}
          activePinned={activePinned}
          patching={snap.patchingIds.has(activePinned.id)}
          pendingAction={snap.pendingActions.get(activePinned.id)}
          collapsed={dockCollapsed}
          onToggleCollapse={() => setDockCollapsed((v) => !v)}
          onSelect={(id) => store.selectPinned(id)}
          onUnpin={(id) => store.unpin(id)}
          onReply={onReply}
          onAction={onAction}
          onHostAction={onHostAction}
        />
      )}
    </section>
  );
}

function ClosedInlinePill({ record }: { record: SurfaceStoreSnapshot["inlineHistory"][number] }) {
  const [expanded, setExpanded] = useState(false);
  const summary =
    record.picks.length > 0
      ? `Picked: ${record.picks.join(", ")}`
      : record.action
        ? `Action: ${record.action}`
        : record.status;

  return (
    <div className="kd-inline-pill-wrap">
      <button type="button" className="kd-inline-pill" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
        <span className="kd-inline-pill-title">{record.title}</span>
        <span className="kd-inline-pill-outcome">{summary}</span>
        <span className="kd-inline-pill-toggle">{expanded ? "Hide" : "Expand"}</span>
      </button>
      {expanded && (
        <div className="kd-inline-pill-body">
          <SurfaceRenderer surface={record.surface} data={record.data} readOnly />
        </div>
      )}
    </div>
  );
}

/** Renders open `slot="inline"` surfaces and collapsible answered pills directly inside the chat flow. */
export function InlineSurfaceList({
  store,
  onReply,
  onAction,
  hostActions,
}: SurfaceCallbacks & { store: SurfaceStore }) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [actionError, setActionError] = useState<string | null>(null);
  const inlineStreaming = snap.streaming && snap.streaming.slot === "inline" ? snap.streaming : null;
  if (snap.inline.length === 0 && snap.inlineHistory.length === 0 && !inlineStreaming) return null;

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
      {snap.inlineHistory.map((rec) => (
        <ClosedInlinePill key={`${rec.id}@${rec.closedAt}`} record={rec} />
      ))}
      {snap.inline.map((item) => (
        <SurfaceRenderer
          key={item.id}
          surface={item.surface}
          data={item.data}
          previousSurface={item.previousSurface ?? null}
          previousReply={item.previousReply ?? null}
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
