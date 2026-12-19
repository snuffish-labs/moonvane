// SurfaceStage & InlineSurfaceList: renders a session's open DSL surfaces (committed or streaming).

import type { SurfaceSnapshotItem } from "@kladler/core";
import type { JsonObject, JsonValue, SurfaceReply } from "@kladler/dsl";
import { useState, useSyncExternalStore } from "react";
import { Button } from "../../ui/components/Button.js";
import type { HostActionVerb } from "../surface/primitives.js";
import { SurfaceRenderer } from "../surface/SurfaceRenderer.js";
import { dispatchHostAction, type HostActionHandlers } from "./host-actions.js";
import type { SurfaceStore } from "./surface-store.js";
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
  activeId,
  onSelect,
}: {
  surfaces: readonly SurfaceSnapshotItem[];
  activeId: string | null;
  onSelect: (id: string) => void;
}) {
  if (surfaces.length <= 1) return null;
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
    </div>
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

  const active = snap.stage.find((s) => s.id === snap.activeId) ?? snap.stage[0] ?? null;

  return (
    <section className="kd-stage" aria-label="Surface stage">
      {snap.streaming && (
        <>
          <div className="kd-stage-streaming" role="status">
            <span>Streaming surface preview…</span>
          </div>
          <SurfaceRenderer dsl={snap.streaming.dsl} streaming data={snap.streaming.data} onHostAction={onHostAction} />
        </>
      )}

      {!snap.streaming && (
        <>
          <StageSwitcher surfaces={snap.stage} activeId={snap.activeId} onSelect={(id) => store.select(id)} />

          {actionError && (
            <p className="kd-stage-alert" role="alert">
              {actionError}
            </p>
          )}

          {active ? (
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
                key={`${active.id}@${active.rev}`}
                surface={active.surface}
                data={active.data}
                previousSurface={active.previousSurface ?? null}
                onReply={(reply, dslText) => onReply(active.id, reply, dslText)}
                onAction={(name, payload, ui) => onAction(active.id, name, payload, ui)}
                onHostAction={onHostAction}
              />
            </>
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
        </>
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
  if (snap.inline.length === 0) return null;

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
          key={`${item.id}@${item.rev}`}
          surface={item.surface}
          data={item.data}
          previousSurface={item.previousSurface ?? null}
          onReply={(reply, dslText) => onReply(item.id, reply, dslText)}
          onAction={(name, payload, ui) => onAction(item.id, name, payload, ui)}
          onHostAction={onHostAction}
        />
      ))}
    </div>
  );
}
