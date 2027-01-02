// SurfaceStage & InlineSurfaceList: renders a session's open DSL surfaces (committed or streaming).

import type { SurfaceSnapshotItem } from "@moonvane/core";
import type { ProviderId } from "@moonvane/core/protocol";
import { type JsonObject, type JsonValue, printSurface, type SurfaceReply } from "@moonvane/dsl";
import { type LucideIcon, Maximize2, Minimize2, PanelRightClose, Pin } from "lucide-react";
import {
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { EmptyState } from "../../ui/components/EmptyState.js";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";
import { StatusPill } from "../../ui/components/StatusPill.js";
import { useKeys } from "../bound-keys.js";
import { Folded } from "../find/unfold.js";
import { ChatMark } from "../help/ChatMark.js";
import type { HelpPart } from "../help/parts.js";
import { usePanelSize } from "../panel-size.js";
import { providerName } from "../parts/provider-badge.js";
import { onTabKeyDown } from "../parts/tab-keys.js";
import { useNote } from "../review/menus.js";
import { CopyDslButton } from "../surface/CopyDslButton.js";
import { OpenSurfaceButton } from "../surface/OpenSurfaceButton.js";
import type { HostActionVerb } from "../surface/primitives.js";
import { SaveTemplateButton } from "../surface/SaveTemplateButton.js";
import { SurfaceRenderer } from "../surface/SurfaceRenderer.js";
import { onSurfaceCommand } from "../surface/surface-commands.js";
import { useHeldSurfaces, useLeavesFocus } from "./held-surfaces.js";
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
  /** Allow-listed host action handlers (`open-file`, `open-review`, `copy`, `refresh`). */
  hostActions?: Omit<HostActionHandlers, "onError">;
};

/** What stands on the stage beside its surfaces, with a tab of its own: an app, or questions on the side. */
export interface StageView {
  /** With a space in it, which the ids Claude gives surfaces never have. */
  id: string;
  name: string;
  /** It stands before the surfaces, which stay in the page. One view at most. */
  front: boolean;
  onShow: () => void;
  /** Another tab was picked. */
  onOther: () => void;
  /** What help says of it. */
  help: HelpPart;
  /** It has a Close of its own, so Hide stage isn't beside it. */
  closes?: true;
  /** Its tab starts with this. */
  icon?: ReactNode;
  /** Its tab comes after the surfaces'. */
  last?: true;
  /** Draws it. `head` is where its own buttons go, beside the tabs. */
  draw: (head: HTMLElement | null) => ReactNode;
}

/** The surface that is a template's draft (plan LB11), and what its maker puts around it on the stage. */
export type StageDraft = {
  /** The surface's id. */
  surface: string;
  /** What its tab says in place of its title. */
  tab: { name: string; icon: ReactNode };
  /** Stands over its header. */
  strip: ReactNode;
  /** What stands under its title, in place of who asked. */
  meta: ReactNode;
  /** Other data to draw it with; undefined for its own. */
  data: JsonObject | undefined;
  /** What stands under its header, and in place of what it shows, or null for that. */
  show: ReactNode;
  instead: ReactNode;
  /** What stands at its end, in place of the ways to use a surface again. */
  after: ReactNode;
};

export type SurfaceStageProps = SurfaceCallbacks & {
  store: SurfaceStore;
  /** Session id for routing palette / command-line surface actions. */
  sessionId?: string;
  /** The session's folder, whose kit Save as template adds to; left out until the session says it. */
  cwd?: string | undefined;
  /** The session's provider backend; absent defaults to Claude. */
  provider?: ProviderId | undefined;
  /** Starts a session in the same folder with this first message, which has Claude show the surface there. */
  onReopen?: ((message: string) => Promise<void>) | undefined;
  /** Whether the stage fills the session, over the chat (TL14), and what its Maximize or Restore does. */
  maximized?: boolean;
  onMaximize?: () => void;
  /** Optional close callback when the user hides the stage pane. */
  onClose?: () => void;
  /** The user has hidden the stage, which is in the page only for the drawings it holds. */
  away?: boolean;
  /** Its surfaces take no answer yet, since nobody would hear it. */
  inert?: boolean;
  /** What else has a tab here, first to last: the running app (plan LD3), another one that Claude uses (CU2), questions on the side (LD13). */
  views?: readonly StageView[];
  /** In a session that makes a template, once that is on the stage. */
  draft?: StageDraft | undefined;
};

function formatAsker(item: SurfaceSnapshotItem): string {
  return item.asker.kind === "subagent" ? `Subagent ${item.asker.label ?? item.asker.id ?? "worker"}` : "Main session";
}

function ViewTab({ view, onSelect }: { view: StageView; onSelect: (id: string) => void }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={view.front}
      tabIndex={view.front ? 0 : -1}
      className="kd-stage-tab"
      // What stands after the surfaces is no part of what the session shows, so find leaves nothing out by it.
      data-find={view.last ? "apart" : undefined}
      onClick={() => onSelect(view.id)}
    >
      {view.icon}
      <span className="kd-stage-tab-name">{view.name}</span>
    </button>
  );
}

/** A surface's tab, on the stage or in the dock, with its right-click menu. */
function SurfaceTab(props: {
  surface: SurfaceSnapshotItem;
  shown: boolean;
  onSelect: (id: string) => void;
  groups: MenuAction[][];
  tab?: StageDraft["tab"] | undefined;
  children?: ReactNode;
}) {
  const { surface, shown, onSelect, groups, tab, children } = props;
  const name = tab?.name ?? (surface.summary.title || surface.id);
  return (
    <ContextMenu
      render={<button type="button" />}
      top={{ kind: "none", label: name }}
      groups={groups}
      role="tab"
      aria-selected={shown}
      tabIndex={shown ? 0 : -1}
      className="kd-stage-tab"
      onClick={() => onSelect(surface.id)}
    >
      {tab?.icon}
      <span className="kd-stage-tab-name" title={name}>
        {name}
      </span>
      {children}
    </ContextMenu>
  );
}

/** Which tab is picked: a view's, or the surface `active` names, the first one when that is gone. */
function pickedTab(
  views: readonly StageView[],
  surfaces: readonly string[],
  active: string | null,
): string | undefined {
  const front = views.find((v) => v.front);
  if (front) return front.id;
  return active !== null && surfaces.includes(active) ? active : surfaces[0];
}

function StageSwitcher({
  surfaces,
  streaming,
  activeId,
  onSelect,
  views,
  draft,
  menuOf,
  children,
}: {
  surfaces: readonly SurfaceSnapshotItem[];
  menuOf: (surface: SurfaceSnapshotItem) => MenuAction[][];
  streaming: StreamingSurfacePreview | null;
  activeId: string | null;
  onSelect: (id: string) => void;
  views: readonly StageView[];
  draft: StageDraft | undefined;
  /** What stands beside the tabs. */
  children: ReactNode;
}) {
  const showStreamingTab = streaming !== null && streaming.slot !== "inline";
  const shown = [...surfaces.map((s) => s.id), ...(showStreamingTab ? [STREAMING_TAB_ID] : [])];
  const [first, last] = [views.filter((v) => !v.last), views.filter((v) => v.last)];
  const ids = [...first.map((v) => v.id), ...shown, ...last.map((v) => v.id)];
  if (views.length === 0 && !draft && ids.length <= 1) return null;
  const selectedId = pickedTab(views, shown, activeId);
  const select = (id: string) => {
    for (const v of views) if (v.id !== id) v.onOther();
    const view = views.find((v) => v.id === id);
    if (view) view.onShow();
    else onSelect(id);
  };
  const strip = (
    <div
      className="kd-stage-strip"
      role="tablist"
      aria-label={first.length > 0 ? "Beside the chat" : "Open surfaces"}
      onKeyDown={(e) => onTabKeyDown(e, ids, selectedId ?? null, select)}
    >
      {first.map((v) => (
        <ViewTab key={v.id} view={v} onSelect={select} />
      ))}
      {surfaces.map((s) => (
        <SurfaceTab
          key={s.id}
          surface={s}
          shown={s.id === selectedId}
          onSelect={select}
          groups={menuOf(s)}
          tab={draft?.surface === s.id ? draft.tab : undefined}
        >
          {s.summary.confidence && <span className="kd-surf-badge">{s.summary.confidence}</span>}
        </SurfaceTab>
      ))}
      {showStreamingTab && (
        <button
          key={STREAMING_TAB_ID}
          type="button"
          role="tab"
          aria-selected={selectedId === STREAMING_TAB_ID}
          tabIndex={selectedId === STREAMING_TAB_ID ? 0 : -1}
          className="kd-stage-tab kd-stage-tab-streaming"
          onClick={() => select(STREAMING_TAB_ID)}
        >
          <span className="kd-stage-tab-name">{streaming.title || streaming.surfaceId || "Streaming…"}</span>
          <span className="kd-surf-badge">{streaming.committing ? "saving" : "live"}</span>
        </button>
      )}
      {last.map((v) => (
        <ViewTab key={v.id} view={v} onSelect={select} />
      ))}
    </div>
  );
  return (
    <div className="kd-stage-head">
      {strip}
      {children}
    </div>
  );
}

function surfaceActivityLabel(pendingAction: string | undefined, patching: boolean): string | null {
  if (patching) return "Updating…";
  if (pendingAction) return `Running ${pendingAction}…`;
  return null;
}

/**
 * One of the stage's own buttons. In a narrow header only its icon shows, with the name as its tooltip. One with a key is
 * named by what it holds, as every button with a key chip is.
 */
function StageTool({
  label,
  Icon,
  kbd,
  onClick,
}: {
  label: string;
  Icon: LucideIcon;
  kbd?: string;
  onClick: () => void;
}) {
  return (
    <Button variant="secondary" title={label} {...(kbd ? { kbd } : { "aria-label": label })} onClick={onClick}>
      <Icon className="kd-surf-icon" aria-hidden="true" />
      <span className="kd-surf-tool-label">{label}</span>
    </Button>
  );
}

/** What every stage's head ends with: Hide stage, then Maximize or Restore. */
export function StageTools({
  maximized,
  onMaximize,
  onClose,
}: {
  maximized: boolean;
  onMaximize?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
}) {
  const maxKey = useKeys()("session.maximize");
  return (
    <>
      {onClose && <StageTool label="Hide stage" Icon={PanelRightClose} onClick={onClose} />}
      {/* Last, so Restore comes where Maximize was, under the pointer. */}
      {onMaximize &&
        (maximized ? (
          <StageTool label="Restore" Icon={Minimize2} kbd={maxKey} onClick={onMaximize} />
        ) : (
          <StageTool label="Maximize" Icon={Maximize2} kbd={maxKey} onClick={onMaximize} />
        ))}
    </>
  );
}

/** The stage's own buttons beside a view's. One that has a Close keeps to it, with the way back once it covers the chat. */
function ViewTools({ closes, ...tools }: ComponentProps<typeof StageTools> & { closes: true | undefined }) {
  if (!closes) return <StageTools {...tools} />;
  return tools.maximized && <StageTools maximized onMaximize={tools.onMaximize} />;
}

/** One of the surfaces that are in the page, seen or not. */
function Held({ shown, children }: { shown: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useLeavesFocus(box, !shown);
  return (
    <div ref={box} className="kd-stage-held" hidden={!shown}>
      {children}
    </div>
  );
}

function ActiveStageSurface({
  active,
  shown,
  drafts,
  patching,
  pendingAction,
  pinned,
  sessionId,
  cwd,
  onReopen,
  onReply,
  onAction,
  onHostAction,
  onTogglePin,
  maximized,
  onMaximize,
  onClose,
  draft,
}: {
  active: SurfaceSnapshotItem;
  /** Whether it is the one on show, which the palette and the command line act on. */
  shown: boolean;
  drafts: SurfaceStore["drafts"];
  patching: boolean;
  pendingAction?: string | undefined;
  pinned: boolean;
  sessionId?: string | undefined;
  cwd?: string | undefined;
  onReopen?: ((message: string) => Promise<void>) | undefined;
  onReply: SurfaceCallbacks["onReply"];
  onAction: SurfaceCallbacks["onAction"];
  onHostAction: (verb: HostActionVerb, args: JsonValue[]) => void;
  onTogglePin: () => void;
  maximized: boolean;
  onMaximize?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
  /** It is a template's draft. */
  draft: StageDraft | undefined;
}) {
  const activity = surfaceActivityLabel(pendingAction, patching);
  const surface = (
    <SurfaceRenderer
      surface={active.surface}
      data={draft?.data ?? active.data}
      previousSurface={active.previousSurface ?? null}
      previousData={active.previousData}
      previousReply={active.previousReply ?? null}
      drafts={drafts}
      commandSessionId={shown ? (sessionId ?? null) : undefined}
      onReply={(reply, dslText) => onReply(active.id, reply, dslText)}
      onAction={(name, payload, ui) => onAction(active.id, name, payload, ui)}
      onHostAction={onHostAction}
      meta={
        <>
          {draft ? draft.meta : `${formatAsker(active)}${active.rev > 1 ? `, revision ${active.rev}` : ""}`}
          {activity && (
            <span role="status">
              <StatusPill state="working" label={activity} />
            </span>
          )}
        </>
      }
      tools={
        <>
          <StageTool label={pinned ? "Unpin" : "Pin"} Icon={Pin} onClick={onTogglePin} />
          <StageTools maximized={maximized} onMaximize={onMaximize} onClose={onClose} />
        </>
      }
      help={<ChatMark part="chat.surface" />}
      under={draft?.show}
      instead={draft?.instead}
      after={
        draft ? (
          draft.after
        ) : (
          <div className="kd-stage-reuse">
            {onReopen && (
              <OpenSurfaceButton
                label="Open in a new session"
                variant="quiet"
                surface={active.surface}
                data={active.data}
                open={onReopen}
              />
            )}
            <CopyDslButton surface={active.surface} data={active.data} />
            {cwd && <SaveTemplateButton cwd={cwd} surface={active.surface} data={active.data} />}
          </div>
        )
      }
    />
  );
  return (
    <>
      {draft?.strip}
      {surface}
    </>
  );
}

function PinnedSurfaceDock({
  dockRef,
  inert,
  pinned,
  activePinned,
  drafts,
  patching,
  pendingAction,
  collapsed,
  onToggleCollapse,
  onSelect,
  onUnpin,
  menuOf,
  onReply,
  onAction,
  onHostAction,
}: {
  dockRef: React.RefObject<HTMLElement | null>;
  inert: boolean;
  pinned: readonly SurfaceSnapshotItem[];
  activePinned: SurfaceSnapshotItem;
  drafts: SurfaceStore["drafts"];
  patching: boolean;
  pendingAction?: string | undefined;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onSelect: (id: string) => void;
  onUnpin: (id: string) => void;
  menuOf: (surface: SurfaceSnapshotItem) => MenuAction[][];
  onReply: SurfaceCallbacks["onReply"];
  onAction: SurfaceCallbacks["onAction"];
  onHostAction: (verb: HostActionVerb, args: JsonValue[]) => void;
}) {
  const activity = surfaceActivityLabel(pendingAction, patching);
  const held = useHeldSurfaces(pinned, activePinned.id);
  return (
    <section ref={dockRef} className="kd-stage-dock" aria-label="Pinned surface" inert={inert}>
      <div className="kd-stage-dock-header">
        <span className="kd-stage-meta-info">
          <span className="kd-stage-dock-label">Pinned · {activePinned.summary.title || activePinned.id}</span>
          {activePinned.rev > 1 && <span className="kd-stage-dock-rev">revision {activePinned.rev}</span>}
          {activity && (
            <span role="status">
              <StatusPill state="working" label={activity} />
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
      <Folded open={!collapsed} onUnfold={onToggleCollapse}>
        {() => (
          <>
            {pinned.length > 1 && (
              <div
                className="kd-stage-strip"
                role="tablist"
                aria-label="Pinned surfaces"
                onKeyDown={(e) =>
                  onTabKeyDown(
                    e,
                    pinned.map((s) => s.id),
                    activePinned.id,
                    onSelect,
                  )
                }
              >
                {pinned.map((s) => (
                  <SurfaceTab
                    key={s.id}
                    surface={s}
                    shown={s.id === activePinned.id}
                    onSelect={onSelect}
                    groups={menuOf(s)}
                  />
                ))}
              </div>
            )}
            <div className="kd-stage-dock-body">
              {held.map((item) => (
                <Held key={item.id} shown={item === activePinned}>
                  <SurfaceRenderer
                    surface={item.surface}
                    data={item.data}
                    previousSurface={item.previousSurface ?? null}
                    previousData={item.previousData}
                    previousReply={item.previousReply ?? null}
                    drafts={drafts}
                    onReply={(reply, dslText) => onReply(item.id, reply, dslText)}
                    onAction={(name, payload, ui) => onAction(item.id, name, payload, ui)}
                    onHostAction={onHostAction}
                  />
                </Held>
              ))}
            </div>
          </>
        )}
      </Folded>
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
  const hasPrimary = Boolean((viewingStreaming && stageStreaming) || active);
  return {
    stageStreaming,
    viewingStreaming,
    active,
    activePinned,
    hasPrimary,
    docked: hasPrimary && activePinned !== null,
  };
}

/** The surfaces the stage has tabs for: with nothing over the dock, the pinned ones. */
const tabsOf = (snap: SurfaceStoreSnapshot, hasPrimary: boolean) =>
  hasPrimary
    ? { surfaces: snap.stage, active: snap.activeId, select: (store: SurfaceStore, id: string) => store.select(id) }
    : {
        ...{ surfaces: snap.pinned, active: snap.activePinnedId },
        select: (store: SurfaceStore, id: string) => store.selectPinned(id),
      };

/** The ids of the surfaces the stage itself holds. A pinned one under another is in the dock, and not among them. */
export const heldByStage = (snap: SurfaceStoreSnapshot): ReadonlySet<string> =>
  new Set(tabsOf(snap, resolveStageContent(snap).hasPrimary).surfaces.map((s) => s.id));

/** The primary surface's share of a stage split with the expanded dock, in percent (DESIGN.md › Divider). */
const DOCK_SPLIT = { usual: 50, min: 15, max: 85 };

/**
 * Over a dock, the primary surface scrolls on its own; otherwise, and in a narrow session view where the split falls
 * back to one scroll, the whole stage pane scrolls.
 */
function scrollPaneOf(stage: HTMLElement | null, primary: HTMLElement | null, docked: boolean): HTMLElement | null {
  if (docked && primary && getComputedStyle(primary).overflowY === "auto") return primary;
  return stage?.parentElement ?? null;
}

function useHandoffScrollPreserve(
  stageRef: React.RefObject<HTMLElement | null>,
  primaryRef: React.RefObject<HTMLElement | null>,
  docked: boolean,
  viewingStreaming: boolean,
  streamingSurfaceId: string | null,
  activeSurfaceId: string | null,
): void {
  const lastViewRef = useRef<{
    kind: "streaming" | "active" | "empty";
    id: string | null;
    pane: HTMLElement | null;
    scrollTop: number;
  }>({ kind: "empty", id: null, pane: null, scrollTop: 0 });

  useLayoutEffect(() => {
    const pane = scrollPaneOf(stageRef.current, primaryRef.current, docked);
    const prev = lastViewRef.current;
    const nextKind = viewingStreaming ? "streaming" : activeSurfaceId ? "active" : "empty";
    const nextId = viewingStreaming ? streamingSurfaceId : activeSurfaceId;
    // A scroll top read from one pane means nothing in the other, so a handoff across a split change keeps its place.
    if (pane && pane === prev.pane && prev.kind === "streaming" && nextKind === "active" && prev.id === nextId) {
      pane.scrollTop = prev.scrollTop;
    }
    lastViewRef.current = { kind: nextKind, id: nextId, pane, scrollTop: pane?.scrollTop ?? 0 };
    if (!pane || !viewingStreaming) return;
    const onScroll = () => {
      lastViewRef.current.scrollTop = pane.scrollTop;
    };
    pane.addEventListener("scroll", onScroll, { passive: true });
    return () => pane.removeEventListener("scroll", onScroll);
  }, [stageRef, primaryRef, docked, viewingStreaming, streamingSurfaceId, activeSurfaceId]);
}

function EmptyStage(props: {
  last: SurfaceStoreSnapshot["history"][number] | undefined;
  provider?: ProviderId | undefined;
  onClose: (() => void) | undefined;
}) {
  const { last, provider, onClose } = props;
  return (
    <EmptyState
      scene="calm"
      line={`No active surface. When ${providerName(provider)} opens a decision, mockup, or live dashboard, it renders here.`}
    >
      {last && (
        <p className="kd-stage-last">
          Last closed: {last.title} ({last.status})
        </p>
      )}
      {onClose && (
        <Button variant="secondary" onClick={onClose}>
          Hide stage
        </Button>
      )}
    </EmptyState>
  );
}

/** Main stage pane for a session's `stage` surfaces, pinned `pane` dock, and progressive streaming previews. */
export function SurfaceStage({
  store,
  sessionId,
  cwd,
  provider,
  onReopen,
  onReply,
  onAction,
  hostActions,
  maximized = false,
  onMaximize,
  onClose,
  away = false,
  inert = false,
  views = [],
  draft,
}: SurfaceStageProps) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [actionError, setActionError] = useState<string | null>(null);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const split = usePanelSize("dock", DOCK_SPLIT);
  useEffect(
    () =>
      onSurfaceCommand(sessionId, (cmd) => {
        if (cmd.kind === "show-surface" && store.getSnapshot().pinnedIds.has(cmd.id)) setDockCollapsed(false);
      }),
    [sessionId, store],
  );
  const stageRef = useRef<HTMLElement>(null);
  const primaryRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  const [viewHead, setViewHead] = useState<HTMLElement | null>(null);
  const front = views.find((v) => v.front);
  const viewShown = away ? undefined : front;
  useLeavesFocus(primaryRef, viewShown !== undefined);
  useLeavesFocus(dockRef, viewShown !== undefined);

  const onHostAction = (verb: HostActionVerb, args: JsonValue[]) => {
    setActionError(null);
    dispatchHostAction(verb, args, { ...hostActions, onError: setActionError });
  };

  const { stageStreaming, viewingStreaming, active, activePinned, hasPrimary, docked } = resolveStageContent(snap);
  const splitWithDock = docked && !dockCollapsed;
  const showing = hasPrimary ? active : activePinned;
  const tabs = tabsOf(snap, hasPrimary);
  const held = useHeldSurfaces(tabs.surfaces, showing?.id ?? null);
  const { note, copy } = useNote();
  /** A tab's right-click menu: what the surface's own buttons do. */
  const menuOf = (s: SurfaceSnapshotItem): MenuAction[][] => [
    [
      snap.pinnedIds.has(s.id)
        ? { label: "Unpin", onSelect: () => store.unpin(s.id) }
        : { label: "Pin", onSelect: () => store.pin(s.id) },
      { label: "Copy DSL", onSelect: () => void copy(printSurface(s.surface, s.data), "the DSL") },
    ],
  ];
  useHandoffScrollPreserve(
    stageRef,
    primaryRef,
    docked,
    viewingStreaming,
    stageStreaming?.surfaceId ?? null,
    active?.id ?? null,
  );

  return (
    <section
      ref={stageRef}
      className="kd-stage"
      aria-label="Surface stage"
      data-view={front !== undefined || undefined}
      data-docked={docked}
      data-split={splitWithDock || undefined}
      style={{ "--kd-split": split.value / 100 } as CSSProperties}
    >
      <StageSwitcher
        surfaces={tabs.surfaces}
        streaming={stageStreaming}
        activeId={tabs.active}
        onSelect={(id) => tabs.select(store, id)}
        views={views}
        draft={draft}
        menuOf={menuOf}
      >
        {viewShown && (
          <>
            <ChatMark part={viewShown.help} />
            <span ref={setViewHead} className="kd-stage-view-head" />
            <ViewTools closes={viewShown.closes} {...{ maximized, onMaximize, onClose }} />
          </>
        )}
      </StageSwitcher>
      {viewShown?.draw(viewHead)}
      {note && <div className="kd-stage-note">{note}</div>}

      {actionError && (
        <p className="kd-stage-alert" role="alert">
          {actionError}
        </p>
      )}

      <div ref={primaryRef} className="kd-stage-primary" tabIndex={-1} inert={inert}>
        {viewingStreaming && stageStreaming && (
          <StreamingStagePreview streaming={stageStreaming} onHostAction={onHostAction} />
        )}
        {held.map((item) => (
          // A draft stays in place when you give it another id, with the source you write that in.
          <Held key={draft?.surface === item.id ? "the draft" : item.id} shown={item === showing}>
            <ActiveStageSurface
              active={item}
              shown={item === showing && !away && !viewShown}
              drafts={store.drafts}
              patching={snap.patchingIds.has(item.id)}
              pendingAction={snap.pendingActions.get(item.id)}
              pinned={!hasPrimary}
              sessionId={sessionId}
              cwd={cwd}
              onReopen={onReopen}
              onReply={onReply}
              onAction={onAction}
              onHostAction={onHostAction}
              onTogglePin={() => (hasPrimary ? store.pin(item.id) : store.unpin(item.id))}
              maximized={maximized}
              onMaximize={onMaximize}
              onClose={onClose}
              draft={draft?.surface === item.id ? draft : undefined}
            />
          </Held>
        ))}
        {!hasPrimary && !activePinned && !front && (
          <EmptyStage last={snap.history[0]} provider={provider} onClose={onClose} />
        )}
      </div>

      {splitWithDock && (
        <Divider
          {...split}
          className="kd-stage-divider"
          what="pinned surface"
          dir="col"
          step={5}
          unit={() => {
            const top = primaryRef.current?.getBoundingClientRect().top ?? 0;
            return ((dockRef.current?.getBoundingClientRect().bottom ?? top) - top) / 100;
          }}
        />
      )}

      {hasPrimary && activePinned && (
        <PinnedSurfaceDock
          dockRef={dockRef}
          inert={inert}
          pinned={snap.pinned}
          activePinned={activePinned}
          drafts={store.drafts}
          patching={snap.patchingIds.has(activePinned.id)}
          pendingAction={snap.pendingActions.get(activePinned.id)}
          collapsed={dockCollapsed}
          onToggleCollapse={() => setDockCollapsed((v) => !v)}
          onSelect={(id) => store.selectPinned(id)}
          onUnpin={(id) => store.unpin(id)}
          menuOf={menuOf}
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
      <Folded open={expanded} onUnfold={() => setExpanded(true)}>
        {() => (
          <div className="kd-inline-pill-body">
            <SurfaceRenderer surface={record.surface} data={record.data} readOnly />
          </div>
        )}
      </Folded>
    </div>
  );
}

/** Renders open `slot="inline"` surfaces and collapsible answered pills directly inside the chat flow. */
export function InlineSurfaceList({
  store,
  onReply,
  onAction,
  hostActions,
  inert,
}: SurfaceCallbacks & {
  store: SurfaceStore;
  /** Nobody takes an answer on them yet. */
  inert: boolean;
}) {
  const snap = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [actionError, setActionError] = useState<string | null>(null);
  const inlineStreaming = snap.streaming && snap.streaming.slot === "inline" ? snap.streaming : null;
  if (snap.inline.length === 0 && snap.inlineHistory.length === 0 && !inlineStreaming) return null;

  const onHostAction = (verb: HostActionVerb, args: JsonValue[]) => {
    setActionError(null);
    dispatchHostAction(verb, args, { ...hostActions, onError: setActionError });
  };

  return (
    <div className="kd-inline-surfaces" inert={inert}>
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
          previousData={item.previousData}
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
