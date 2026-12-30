import type { KeyboardEvent, ReactNode } from "react";
import { systemText } from "../../shared/key-map.js";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";
import { WorkLeftMarks } from "../../ui/components/SessionRow.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { type Block, type Heading, listed, said } from "./blocks.js";
import type { SessionDrag } from "./drag.js";
import { isShown } from "./folded.js";
import type { Nudge, RowOrder } from "./row-order.js";
import { isLed } from "./sessions.js";
import type { WorkspaceEntry } from "./Window.js";
import { leadOf, nudges } from "./WorkspaceRow.js";

const RINGS: readonly [RingState, string][] = [
  ["waiting", "waiting"],
  ["done", "done"],
  ["working", "working"],
  ["idle", "idle"],
];

/** What says most of a workspace: its own coordinator, or the most urgent of its sessions. */
const ringOf = (row: WorkspaceEntry) => (isLed(row) ? row.focus : leadOf(row.sessions))?.ring ?? "idle";

/** How many workspaces of each kind a folded heading hides, a ring each. */
function Rings({ rows }: { rows: readonly WorkspaceEntry[] }) {
  return RINGS.map(([ring, word]) => {
    const n = rows.filter((r) => ringOf(r) === ring).length;
    return (
      n > 0 && (
        <span key={ring} className="kd-headed-count" role="img" aria-label={`${n} ${word}`}>
          <StatusRing state={ring} size={12} />
          <span className="kd-headed-number">{n}</span>
        </span>
      )
    );
  });
}

interface HeadingProps {
  block: Block;
  heading: Heading;
  open: boolean;
  /** The session shown is under it, out of sight while it is folded. */
  holds: boolean;
  vimKeys: boolean;
  mac: boolean;
  drag: SessionDrag;
  lands: boolean;
  nudge: Nudge | undefined;
  onFold: (folded: boolean) => void;
  children: ReactNode;
}

/** A project's or a branch's heading, or the line over the idle ones (board WV-list), and what stands under it unless it is folded. */
function Headed(props: HeadingProps) {
  const { block, heading, open, holds, vimKeys, mac, drag, lands, nudge, onFold, children } = props;
  const { kind, workLeft } = heading;
  const idle = `${block.rows.length} idle`;
  const name = kind === "idle" ? `${idle} for over a day` : heading.name;
  const onKeyDown = (e: KeyboardEvent) => {
    if (nudges(nudge, e) || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const folds = e.key === "ArrowLeft" || (vimKeys && e.key === "h");
    const opens = e.key === "ArrowRight" || (vimKeys && e.key === "l");
    if (!folds && !opens) return;
    e.preventDefault();
    if (folds === open) onFold(folds);
  };
  const move = (label: string, keys: string, to: (() => void) | null): MenuAction => ({
    label,
    keys: systemText(keys, mac),
    disabled: to === null,
    onSelect: () => to?.(),
  });
  const dragged = lands ? "gap" : "away";
  return (
    <section
      className="kd-headed"
      data-kind={kind}
      aria-label={name}
      data-row={block.id}
      data-dragged={drag.row === block.id ? dragged : undefined}
    >
      <ContextMenu
        className="kd-headed-line"
        top={{ kind: "title", title: name }}
        groups={[
          [{ label: open ? "Fold" : "Open", keys: open ? "←" : "→", onSelect: () => onFold(open) }],
          ...(nudge ? [[move("Move up", "⌥↑", nudge.up), move("Move down", "⌥↓", nudge.down)]] : []),
        ]}
        {...(nudge && drag.source(null, block.id))}
      >
        <button
          type="button"
          className="kd-headed-head"
          title={name}
          aria-expanded={open}
          data-holds={(holds && !open) || undefined}
          onClick={() => onFold(open)}
          onKeyDown={onKeyDown}
        >
          <svg viewBox="0 0 16 16" aria-hidden="true" className="kd-headed-chevron">
            <path d="m6 4 4 4-4 4" />
          </svg>
          <span className="kd-headed-name">
            {kind === "idle" ? (
              <>
                <b>{idle}</b> <span>for over a day</span>
              </>
            ) : (
              name
            )}
          </span>
          {kind !== "idle" && (
            <span className="kd-headed-end">
              {open ? kind === "project" && block.rows.length : <Rings rows={block.rows} />}
              <WorkLeftMarks workLeft={workLeft} />
            </span>
          )}
        </button>
      </ContextMenu>
      {open && children}
    </section>
  );
}

interface ListProps {
  order: Pick<RowOrder, "blocks" | "folded" | "onFold" | "nudge" | "lands">;
  /** The session shown. */
  shown: string | null;
  /** Whether the sidebar is its rail, whose cards say where a session is in full. */
  rail: boolean;
  vimKeys: boolean;
  mac: boolean;
  drag: SessionDrag;
  /** Draws a workspace's row, which is the `n`th that shows. */
  draw: (row: WorkspaceEntry, n: number) => ReactNode;
}

/** The sidebar's rows, under their headings when they are grouped. */
export function WorkspaceList({ order, shown, rail, vimKeys, mac, drag, draw }: ListProps) {
  const numbers = new Map(listed(order.blocks, order.folded).map((row, i) => [row.id, i]));
  const holds = (row: WorkspaceEntry) => row.sessions.some((s) => isShown(s, shown));
  const blocks = (all: readonly Block[], over: readonly Block[]): ReactNode =>
    // One list by their ids: a row drawn anew while it is dragged would lose the end of its drag.
    all.flatMap((block): ReactNode[] => {
      if (!block.heading)
        return block.rows.map((row) => draw(rail ? row : said(row, over), numbers.get(row.id) ?? numbers.size));
      return [
        <Headed
          key={block.id}
          {...{ block, heading: block.heading, vimKeys, mac, drag }}
          open={!order.folded.has(block.id)}
          holds={block.rows.some(holds)}
          lands={order.lands}
          nudge={order.nudge(block.id)}
          onFold={(folded) => order.onFold(block.id, folded)}
        >
          {blocks(block.parts ?? [], [...over, block])}
        </Headed>,
      ];
    });
  return blocks(order.blocks, []);
}
