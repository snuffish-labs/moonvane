import { Maximize2, Minimize2 } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, type PointerEvent, useRef } from "react";
import type { Zone } from "../../shared/workspaces.js";
import { PullIcon } from "../../ui/components/SessionRow.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { type SessionDrag, zoneAt } from "./drag.js";
import { type RowActions, RowMenu } from "./row-menu.js";
import type { DividerEntry, PaneEntry, SessionEntry, WorkspaceEntry } from "./Window.js";

/** How far an arrow key moves a divider: a twentieth of the space its split shares. */
const STEP = 0.05;

/** A box's place as the CSS that draws it reads it: shares of the stage in `--x`, `--y`, `--w` and `--h`. */
const placed = (b: { x: number; y: number; w: number; h: number }, more: Record<string, number> = {}) =>
  ({ "--x": b.x, "--y": b.y, "--w": b.w, "--h": b.h, ...more }) as CSSProperties;

interface PanesProps {
  /** The workspace laid out in panes, each pane's shown session as its `active`. */
  row: WorkspaceEntry;
  /** The session the window shows: its pane is the focused one. */
  shown: string;
  onSelect: (id: string) => void;
  /** The tab strip's button that moves the pane's shown session to a row of its own. */
  onOwnRow: (session: string) => void;
  /** The tab strip's Maximize or Restore, for the pane's shown session (TL14); null with one pane, which fills it all. */
  onMaximize: ((session: string) => void) | null;
  /** Whether the pane drawn is maximized, over the others. */
  maximized: boolean;
  /** A divider moved: while it is dragged (`done` false), then where it was let go or where a key put it. */
  onResize: (split: string, ratio: number, done: boolean) => void;
  /** A session being dragged (WS4): each tab is one to drag. */
  drag: SessionDrag;
  /** macOS: the menu's keys are ⌘'s, Ctrl's elsewhere. */
  mac: boolean;
  /** Settings › Vim's Vim keys: V, S and T place a session only with them on. */
  vimKeys: boolean;
  /** What a tab's right-click menu does to the tab's session, shown or not. */
  actions: RowActions;
  /** Place in this workspace, on a tab: the tab's session beside, below or as a tab of the shown session's pane. */
  onPlace: (session: string, key: "v" | "s" | "t") => void;
}

/** One pane's frame: its tab strip, a tab per session, and the button that gives its shown session a row of its own. */
function Pane({
  pane,
  focused,
  onSelect,
  onOwnRow,
  onMaximize,
  maximized,
  drag,
  mac,
  vimKeys,
  actions,
  onPlace,
}: { pane: PaneEntry; focused: boolean } & PanesProps) {
  return (
    <section
      className="kd-workspace-pane"
      aria-label={`${pane.active.name} pane`}
      data-focused={focused || undefined}
      style={placed(pane)}
    >
      <div className="kd-workspace-tabs">
        <div className="kd-workspace-tablist" role="tablist" aria-label="Sessions in this pane">
          {pane.tabs.map((t) => (
            <RowMenu
              key={t.id}
              session={t}
              mac={mac}
              vimKeys={vimKeys}
              actions={actions}
              onPlace={onPlace}
              // The tab itself is the area, so the tab strip holds only tabs.
              render={<button type="button" />}
              role="tab"
              className="kd-workspace-tab"
              aria-selected={t.id === pane.active.id}
              onClick={() => onSelect(t.id)}
              {...drag.source(t.id)}
            >
              <StatusRing state={t.ring} size={12} />
              <span className="kd-workspace-tab-name">
                {t.pull && <PullIcon />}
                {t.name}
              </span>
            </RowMenu>
          ))}
        </div>
        {onMaximize && (
          <button
            type="button"
            className="kd-workspace-tool"
            aria-label={`${maximized ? "Restore" : "Maximize"} the ${pane.active.name} pane`}
            title={`${maximized ? "Restore" : "Maximize"} the ${pane.active.name} pane`}
            onClick={() => onMaximize(pane.active.id)}
          >
            {maximized ? <Minimize2 size={14} aria-hidden="true" /> : <Maximize2 size={14} aria-hidden="true" />}
          </button>
        )}
        <button
          type="button"
          className="kd-workspace-tool"
          aria-label={`Move ${pane.active.name} to its own row`}
          title={`Move ${pane.active.name} to its own row`}
          onClick={() => onOwnRow(pane.active.id)}
        >
          <svg width={14} height={14} viewBox="0 0 16 16" aria-hidden="true">
            <path d="M9 2.5h4.5V7M13.5 2.5 7.5 8.5M11.5 9.5v4h-9v-9h4" />
          </svg>
        </button>
      </div>
    </section>
  );
}

/** Where the pointer is along a divider's split, as the share of its first side; null while the stage has no size. */
function ratioAt(e: PointerEvent<HTMLElement>, d: DividerEntry): number | null {
  const stage = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
  const r =
    d.dir === "row"
      ? ((e.clientX - stage.left) / stage.width - d.x) / d.w
      : ((e.clientY - stage.top) / stage.height - d.y) / d.h;
  return Number.isFinite(r) ? r : null;
}

/** A divider between a split's sides: dragged, or moved with the arrow keys along its split. */
function Divider({ d, onResize }: { d: DividerEntry; onResize: PanesProps["onResize"] }) {
  const back = d.dir === "row" ? "ArrowLeft" : "ArrowUp";
  const on = d.dir === "row" ? "ArrowRight" : "ArrowDown";
  const key = (e: KeyboardEvent) => {
    if (e.key !== back && e.key !== on) return;
    e.preventDefault();
    onResize(d.split, d.ratio + (e.key === on ? STEP : -STEP), true);
  };
  const at = d.dir === "row" ? d.x + d.w * d.ratio : d.y + d.h * d.ratio;
  // Where the drag last drew it, so a drag the browser cancels (no pointerup) still ends there.
  const last = useRef<number | null>(null);
  const end = () => {
    if (last.current !== null) onResize(d.split, last.current, true);
    last.current = null;
  };
  return (
    // biome-ignore lint/a11y/useSemanticElements: an <hr> takes no focus or keys; a focusable separator is ARIA's splitter.
    <div
      className="kd-workspace-divider"
      role="separator"
      tabIndex={0}
      data-dir={d.dir}
      aria-orientation={d.dir === "row" ? "vertical" : "horizontal"}
      aria-label="Resize panes. Arrow keys move it."
      aria-valuenow={Math.round(d.ratio * 100)}
      aria-valuemin={15}
      aria-valuemax={85}
      style={placed(d, { "--at": at })}
      onKeyDown={key}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const r = e.currentTarget.hasPointerCapture(e.pointerId) ? ratioAt(e, d) : null;
        if (r === null) return;
        last.current = r;
        onResize(d.split, r, false);
      }}
      onPointerUp={(e) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
        last.current = ratioAt(e, d) ?? last.current;
        end();
        e.currentTarget.releasePointerCapture(e.pointerId);
      }}
      onLostPointerCapture={end}
    >
      <span />
    </div>
  );
}

/** Whether `entry` is `session` or holds it as an earlier phase of its plan. */
const holds = (entry: SessionEntry, session: string) =>
  entry.id === session || entry.earlierPhases?.some((e) => e.id === session) === true;

/**
 * The frames of a workspace laid out in panes (WS3, board *Workspace · A*), over the views the stage draws in them:
 * each pane's tab strip, the focused pane's outline, and the dividers between them.
 */
export function Panes(props: PanesProps) {
  const focused = props.row.panes.find(
    (p) => holds(p.active, props.shown) || p.tabs.some((t) => holds(t, props.shown)),
  )?.id;
  return (
    <div className="kd-workspace-panes">
      {props.row.panes.map((p) => (
        <Pane key={p.id} {...props} pane={p} focused={p.id === focused && props.row.panes.length > 1} />
      ))}
      {props.row.dividers.map((d) => (
        <Divider key={d.split} d={d} onResize={props.onResize} />
      ))}
    </div>
  );
}

/** What a drop on each part of a pane does, as its highlight says it. */
const DOES: Record<Zone, string> = {
  left: "Split left",
  right: "Split right",
  top: "Split up",
  bottom: "Split down",
  centre: "Add as a tab",
};

/** Where in its box a drag event is, as a zone of the pane. */
const zoneOf = (e: { clientX: number; clientY: number; currentTarget: HTMLElement }) => {
  const r = e.currentTarget.getBoundingClientRect();
  return zoneAt((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
};

/**
 * While a session is dragged (WS4, board *Workspace · A*), a layer over each pane of the shown workspace that takes it:
 * near a side it splits the pane that way, in the middle it adds a tab. The part a drop would take shows as it would.
 * Over the views too, which as frames of their own would never see the drag.
 */
export function Drops({ panes, drag }: { panes: readonly PaneEntry[]; drag: SessionDrag }) {
  if (!drag.session) return null;
  return (
    <div className="kd-workspace-panes">
      {panes.map((p) => {
        const zone = (Object.keys(DOES) as Zone[]).find((z) => drag.over === `${p.id}:${z}`);
        return (
          <div
            key={p.id}
            className="kd-workspace-drop"
            style={placed(p)}
            {...drag.target(
              (e) => `${p.id}:${zoneOf(e)}`,
              (e) => ({ pane: p.id, zone: zoneOf(e) }),
            )}
          >
            {zone && (
              <span className="kd-workspace-zone" data-zone={zone}>
                <span>{DOES[zone]}</span>
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
