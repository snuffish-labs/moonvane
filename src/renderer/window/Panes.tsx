import type { CSSProperties } from "react";
import type { Zone } from "../../shared/workspaces.js";
import { Divider } from "../../ui/components/Divider.js";
import { PullIcon } from "../../ui/components/SessionRow.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { type SessionDrag, zoneAt } from "./drag.js";
import { MaximizeIcon } from "./MaximizeIcon.js";
import { type RowActions, RowMenu } from "./row-menu.js";
import { canLeave } from "./sessions.js";
import type { DividerEntry, PaneEntry, SessionEntry, WorkspaceEntry } from "./Window.js";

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
  row,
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
        <div
          className="kd-workspace-tablist"
          role="tablist"
          aria-label="Sessions in this pane"
          onKeyDown={(e) => {
            const { tabs } = pane;
            const at = tabs.findIndex((t) => t.id === pane.active.id);
            if (at === -1 || tabs.length === 0) return;
            const moves: Record<string, number> = {
              ArrowRight: (at + 1) % tabs.length,
              ArrowLeft: (at - 1 + tabs.length) % tabs.length,
              Home: 0,
              End: tabs.length - 1,
            };
            const to = moves[e.key];
            const next = to === undefined ? undefined : tabs[to];
            if (to === undefined || !next) return;
            e.preventDefault();
            onSelect(next.id);
            const buttons = e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]');
            buttons[to]?.focus();
          }}
        >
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
              tabIndex={t.id === pane.active.id ? 0 : -1}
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
            <MaximizeIcon maximized={maximized} />
          </button>
        )}
        {canLeave(row, pane.active.id) && (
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
        )}
      </div>
    </section>
  );
}

/** The divider between a split's sides, which shares its space between them in percent. */
function PaneDivider({ d, onResize }: { d: DividerEntry; onResize: PanesProps["onResize"] }) {
  const at = d.dir === "row" ? d.x + d.w * d.ratio : d.y + d.h * d.ratio;
  return (
    <Divider
      className="kd-workspace-divider"
      what="panes"
      dir={d.dir}
      value={d.ratio * 100}
      min={15}
      max={85}
      step={5}
      unit={(divider) => {
        const stage = (divider.parentElement as HTMLElement).getBoundingClientRect();
        return (d.dir === "row" ? stage.width * d.w : stage.height * d.h) / 100;
      }}
      onResize={(share, done) => onResize(d.split, share / 100, done)}
      onReset={() => onResize(d.split, 0.5, true)}
      style={placed(d, { "--at": at })}
    />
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
        <PaneDivider key={d.split} d={d} onResize={props.onResize} />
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
