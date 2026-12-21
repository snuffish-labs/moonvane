// SurfaceRenderer: native React renderer for `@kladler/dsl` surfaces (streaming or committed).

import {
  type Diagnostic,
  type DslNode,
  extractSurfaceSummary,
  type JsonObject,
  type JsonValue,
  parseAndValidateSurface,
  parseDsl,
  type SurfaceReply,
  serializeReply,
  validateSurface,
} from "@kladler/dsl";
import { type KeyboardEvent, useCallback, useDeferredValue, useEffect, useMemo, useState } from "react";
import { onSurfaceCommand, type SurfaceCommand } from "../session/surface-commands.js";
import { type HostActionVerb, NodeView, type RenderCtx } from "./primitives.js";
import { CommentEditorBar, SurfaceFooter, SurfaceHeader } from "./SurfaceToolbar.js";
import { buildSurfaceReply, diffSurfaceSummary, type SurfaceStateApi, useSurfaceState } from "./state.js";
import "./surface.css";

export type SurfaceRendererProps = {
  /** Pre-validated surface AST, or omit and pass raw `dsl` source. */
  surface?: DslNode;
  /** Raw DSL source string (supports `streaming` progressive rendering). */
  dsl?: string;
  /** Tolerates incomplete trailing tokens/blocks while streaming from AG-UI. */
  streaming?: boolean;
  /** Agent-owned `$data` object synchronized via AG-UI `STATE_SNAPSHOT` / `STATE_DELTA`. */
  data?: JsonObject;
  /** Optional previous version of the surface to enable structural AST diff highlighting. */
  previousSurface?: DslNode | null;
  /** When set (not undefined), subscribes to palette/command-line `SURFACE_COMMAND` events for this session. */
  commandSessionId?: string | null;
  /** Called when the user commits a blocking surface reply (Send / Accept recommended). */
  onReply?: (reply: SurfaceReply, dslText: string) => void;
  /** Called immediately when a live `emit("name", payload)` action fires. */
  onAction?: (name: string, payload: JsonValue | undefined, ui: JsonObject) => void;
  /** Called when an allow-listed host action (`open-file`, `open-review`, `copy`) fires. */
  onHostAction?: (verb: HostActionVerb, args: JsonValue[]) => void;
  /** Read-only replay mode (e.g. HistoryView): hides reply footer and editing/commenting tools. */
  readOnly?: boolean;
};

type ResolvedSurface = {
  node: DslNode | null;
  diagnostics: Diagnostic[];
  incomplete: boolean;
};

function resolveSurfaceInput(
  surface: DslNode | undefined,
  dsl: string | undefined,
  streaming: boolean,
): ResolvedSurface {
  if (surface) {
    if (surface.id) return { node: surface, diagnostics: [], incomplete: Boolean(surface.incomplete) };
    const validated = validateSurface(surface);
    return { node: validated.surface ?? surface, diagnostics: validated.diagnostics, incomplete: false };
  }
  if (!dsl) return { node: null, diagnostics: [], incomplete: false };
  if (streaming) {
    const parsed = parseDsl(dsl, { streaming: true });
    const root = parsed.nodes[0] ?? null;
    if (!root) return { node: null, diagnostics: parsed.diagnostics, incomplete: parsed.incomplete };
    const normalized = root.kind === "surface" ? (validateSurface(root).surface ?? root) : root;
    return { node: normalized, diagnostics: parsed.diagnostics, incomplete: parsed.incomplete };
  }
  const validated = parseAndValidateSurface(dsl);
  return { node: validated.surface, diagnostics: validated.diagnostics, incomplete: false };
}

function scanSurfaceFlags(root: DslNode): { hasFrames: boolean; hasEditable: boolean } {
  let hasFrames = false;
  let hasEditable = false;
  const visit = (n: DslNode): void => {
    if (n.kind === "frame") hasFrames = true;
    if (n.props.editable?.kind === "boolean" && n.props.editable.value) hasEditable = true;
    for (const c of n.children) visit(c);
  };
  visit(root);
  return { hasFrames, hasEditable };
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function RevisionBanner({
  viewingPrevious,
  revView,
  previousSurface,
  diffSummary,
}: {
  viewingPrevious: boolean;
  revView: "current" | "previous" | "diff";
  previousSurface: DslNode | null;
  diffSummary: { added: number; changed: number; removed: { id: string; kind: string }[] };
}) {
  if (!previousSurface) return null;
  if (viewingPrevious) {
    return (
      <div className="kd-surf-rev-banner" role="status">
        Viewing previous revision ({previousSurface.id ?? "previous"})
      </div>
    );
  }
  if (revView !== "diff") return null;
  return (
    <div className="kd-surf-rev-banner" role="status">
      <span>
        +{diffSummary.added} added · {diffSummary.changed} changed · -{diffSummary.removed.length} removed
      </span>
      {diffSummary.removed.length > 0 && (
        <span className="kd-surf-mono">Removed: {diffSummary.removed.map((r) => `@${r.id}`).join(", ")}</span>
      )}
    </div>
  );
}

const REV_ORDER = ["current", "diff", "previous"] as const;

type SurfaceCommandTargetOpts = {
  commandSessionId: string | null | undefined;
  readOnly: boolean;
  summaryId: string | null;
  hasPrevious: boolean;
  state: SurfaceStateApi;
  acceptRecommended: () => void;
  copyReply: () => void;
};

function runSurfaceCommand(cmd: SurfaceCommand, opts: SurfaceCommandTargetOpts): void {
  const { hasPrevious, state, acceptRecommended, copyReply } = opts;
  switch (cmd.kind) {
    case "toggle-comment":
      state.setMode(state.draft.mode === "comment" ? "interact" : "comment");
      return;
    case "cycle-rev-view": {
      if (!hasPrevious) return;
      const idx = REV_ORDER.indexOf(state.draft.revView);
      state.setRevView(REV_ORDER[(idx + 1) % REV_ORDER.length] ?? "diff");
      return;
    }
    case "accept-recommended":
      acceptRecommended();
      return;
    case "copy-reply":
      copyReply();
      return;
    default:
      return;
  }
}

function useSurfaceCommandTarget(opts: SurfaceCommandTargetOpts) {
  const { commandSessionId, readOnly, summaryId, hasPrevious, state, acceptRecommended, copyReply } = opts;
  useEffect(() => {
    if (commandSessionId === undefined || readOnly || !summaryId) return;
    return onSurfaceCommand(commandSessionId, (cmd) =>
      runSurfaceCommand(cmd, {
        commandSessionId,
        readOnly,
        summaryId,
        hasPrevious,
        state,
        acceptRecommended,
        copyReply,
      }),
    );
  }, [commandSessionId, readOnly, summaryId, hasPrevious, state, acceptRecommended, copyReply]);
}

function isPlainSurfaceKey(e: KeyboardEvent<HTMLElement>): boolean {
  return !isTypingTarget(e.target) && !e.metaKey && !e.ctrlKey && !e.altKey;
}

function useStableStreamingNode(node: DslNode | null, streaming: boolean): DslNode | null {
  const [lastGood, setLastGood] = useState<DslNode | null>(null);
  if (streaming && node && node !== lastGood) setLastGood(node);
  if (!streaming && lastGood !== null) setLastGood(null);
  return streaming ? (node ?? lastGood) : node;
}

function EmptySurfaceView({ streaming, diagnostics }: { streaming: boolean; diagnostics: readonly Diagnostic[] }) {
  if (streaming) {
    return (
      <section className="kd-surf" aria-label="Surface preview">
        <div className="kd-surf-meta" role="status">
          Building surface…
        </div>
      </section>
    );
  }
  return (
    <section className="kd-surf" aria-label="Surface diagnostics">
      <div className="kd-surf-diag" role="alert">
        {diagnostics.length > 0
          ? diagnostics.map((d) => (
              <div key={`${d.code}:${d.line}:${d.col}:${d.message}`}>
                {d.line}:{d.col} — {d.message}
              </div>
            ))
          : "Waiting for surface…"}
      </div>
    </section>
  );
}

/** Renders a `@kladler/dsl` surface with local `$ui` interactivity, commenting, copy editing, and keyboard shortcuts. */
export function SurfaceRenderer({
  surface,
  dsl,
  streaming = false,
  data = {},
  previousSurface = null,
  commandSessionId,
  onReply,
  onAction,
  onHostAction,
  readOnly = false,
}: SurfaceRendererProps) {
  const deferredDsl = useDeferredValue(dsl);
  const effectiveDsl = streaming ? deferredDsl : dsl;
  const resolved = useMemo(
    () => resolveSurfaceInput(surface, effectiveDsl, streaming),
    [surface, effectiveDsl, streaming],
  );
  const node = useStableStreamingNode(resolved.node, streaming);
  const summary = useMemo(() => (node ? extractSurfaceSummary(node) : null), [node]);
  const state = useSurfaceState(node);
  const diffSummary = useMemo(
    () => (node ? diffSurfaceSummary(previousSurface, node) : { marks: new Map(), added: 0, changed: 0, removed: [] }),
    [previousSurface, node],
  );
  const flags = useMemo(() => (node ? scanSurfaceFlags(node) : { hasFrames: false, hasEditable: false }), [node]);

  const sendReply = useCallback(
    (overridePicks?: string[], explicitAction?: { name: string; input?: string }) => {
      if (!summary || readOnly) return;
      const draft = overridePicks ? { ...state.draft, picks: overridePicks } : state.draft;
      const reply = buildSurfaceReply(summary.id, draft, state.initialUi, state.initialTokens, explicitAction);
      onReply?.(reply, serializeReply(reply));
    },
    [summary, readOnly, state.draft, state.initialUi, state.initialTokens, onReply],
  );

  const acceptRecommended = useCallback(() => {
    if (!summary?.recommended || readOnly) return;
    state.setPick(summary.recommended);
    sendReply([summary.recommended]);
  }, [summary, readOnly, state, sendReply]);

  const copyReply = useCallback(() => {
    if (!summary || readOnly) return;
    const reply = buildSurfaceReply(summary.id, state.draft, state.initialUi, state.initialTokens);
    const dslText = serializeReply(reply);
    if (onHostAction) {
      onHostAction("copy", [dslText]);
    } else if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(dslText);
    }
  }, [summary, readOnly, state.draft, state.initialUi, state.initialTokens, onHostAction]);

  useSurfaceCommandTarget({
    commandSessionId,
    readOnly,
    summaryId: summary?.id ?? null,
    hasPrevious: previousSurface !== null,
    state,
    acceptRecommended,
    copyReply,
  });

  const handleAgentAction = useCallback(
    (name: string, payload: JsonValue | undefined) => {
      if (readOnly) return;
      if (summary?.wait && onReply && !onAction) {
        sendReply(undefined, { name });
        return;
      }
      onAction?.(name, payload, state.draft.ui);
    },
    [readOnly, summary, onReply, onAction, sendReply, state.draft.ui],
  );

  const handleHostAction = useCallback(
    (verb: HostActionVerb, args: JsonValue[]) => {
      onHostAction?.(verb, args);
    },
    [onHostAction],
  );

  const handleUnmodifiedKey = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      if (!summary || readOnly || !isPlainSurfaceKey(e)) return;
      if (e.shiftKey && e.key.toLowerCase() === "r" && summary.recommended) {
        e.preventDefault();
        acceptRecommended();
        return;
      }
      const choice = e.key >= "1" && e.key <= "9" ? summary.choices[Number(e.key) - 1] : undefined;
      if (choice) {
        e.preventDefault();
        state.togglePick(choice.id, false);
        return;
      }
      if (e.key === "Enter" && summary.recommended && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        acceptRecommended();
      }
    },
    [summary, readOnly, state, acceptRecommended],
  );

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLElement>) => {
      if (!summary || readOnly) return;
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        sendReply();
        return;
      }
      if (e.key === "Escape" && state.draft.mode !== "interact") {
        e.preventDefault();
        state.setMode("interact");
        return;
      }
      handleUnmodifiedKey(e);
    },
    [summary, readOnly, state, sendReply, handleUnmodifiedKey],
  );

  if (!node || !summary) {
    return <EmptySurfaceView streaming={streaming} diagnostics={resolved.diagnostics} />;
  }

  const viewingPrevious = state.draft.revView === "previous" && previousSurface !== null;
  const activeRoot = viewingPrevious ? previousSurface : node;
  const effectiveReadOnly = readOnly || viewingPrevious;

  const ctx: RenderCtx = {
    surface: activeRoot,
    summary,
    data,
    state,
    diffMarks: diffSummary.marks,
    onAgentAction: handleAgentAction,
    onHostAction: handleHostAction,
    onAcceptRecommended: acceptRecommended,
    readOnly: effectiveReadOnly,
  };

  return (
    <section
      className="kd-surf"
      data-slot={summary.slot}
      data-mode={state.draft.mode}
      data-readonly={effectiveReadOnly ? "true" : undefined}
      aria-label={summary.title}
      onKeyDown={handleKeyDown}
    >
      <SurfaceHeader
        summary={summary}
        state={state}
        hasFrames={flags.hasFrames}
        hasEditable={flags.hasEditable}
        hasPrevious={previousSurface !== null}
        streaming={streaming && resolved.incomplete}
        readOnly={readOnly}
      />
      <RevisionBanner
        viewingPrevious={viewingPrevious}
        revView={state.draft.revView}
        previousSurface={previousSurface}
        diffSummary={diffSummary}
      />
      {!streaming && resolved.diagnostics.length > 0 && (
        <div className="kd-surf-diag" role="alert">
          {resolved.diagnostics.map((d) => (
            <div key={`${d.code}:${d.line}:${d.col}:${d.message}`}>
              {d.line}:{d.col} — {d.message}
            </div>
          ))}
        </div>
      )}
      {!effectiveReadOnly && <CommentEditorBar state={state} />}
      <div className="kd-surf-body">
        {activeRoot.children.map((child, idx) => (
          <NodeView key={child.id ?? `${child.kind}-${idx}`} node={child} ctx={ctx} />
        ))}
      </div>
      {!effectiveReadOnly && (
        <SurfaceFooter
          summary={summary}
          state={state}
          onAcceptRecommended={acceptRecommended}
          onSend={() => sendReply()}
        />
      )}
    </section>
  );
}
