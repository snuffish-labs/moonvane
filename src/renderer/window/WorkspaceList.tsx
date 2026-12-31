import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { systemText } from "../../shared/key-map.js";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";
import { WorkLeftMarks } from "../../ui/components/SessionRow.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { type Block, type Heading, listed, said } from "./blocks.js";
import type { SessionDrag } from "./drag.js";
import { isShown } from "./folded.js";
import type { Groups } from "./groups.js";
import type { Nudge, RowOrder } from "./row-order.js";
import type { WorkspaceEntry } from "./Window.js";
import { leadOf, nudges } from "./WorkspaceRow.js";

const RINGS: readonly [RingState, string][] = [
  ["waiting", "waiting"],
  ["done", "done"],
  ["working", "working"],
  ["idle", "idle"],
];

/** What says most of a workspace: its own coordinator, or the most urgent of its sessions. */
const ringOf = (row: WorkspaceEntry) => (row.focus.coordinator ? row.focus : leadOf(row.sessions))?.ring ?? "idle";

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

/** Two frames, one behind the other, before the name of a group of yours: what tells it from a project. */
function GroupIcon() {
  return (
    <svg width={14} height={14} viewBox="0 0 14 14" aria-hidden="true" className="kd-headed-group">
      <path d="M2 5.500h6.500v6.500H2zM5 5.500V2.500h6.500v6.500H8.500" />
    </svg>
  );
}

/** Where a group's name is written, in place of it. Leaving it saves too; `keys` says whether ↵ or Esc closed it. */
function NameField({ name, onDone }: { name: string; onDone: (name: string, keys: boolean) => void }) {
  // Taking the focused field away blurs it, after ↵ or Esc has closed it.
  const closed = useRef(false);
  const close = (next: string, keys: boolean) => {
    if (closed.current) return;
    closed.current = true;
    onDone(next.trim() || name, keys);
  };
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  return (
    <input
      ref={field}
      className="kd-headed-field"
      aria-label="Name of the group"
      defaultValue={name}
      onBlur={(e) => close(e.currentTarget.value, false)}
      onKeyDown={(e) => {
        // The window's own keys act on ↵ and Esc too.
        if (!(e.metaKey || e.ctrlKey || e.altKey)) e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key !== "Enter" && e.key !== "Escape") return;
        // The heading gets the focus at once, and the rest of the press would fold it.
        e.preventDefault();
        close(e.key === "Enter" ? e.currentTarget.value : name, true);
      }}
    />
  );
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
  groups: Groups;
}

/** What a heading's right-click menu does: folds it and moves it, and on a group of yours also names it and takes it away. */
function headMenu({ block, open, mac, nudge, onFold, groups }: HeadingProps): MenuAction[][] {
  const move = (label: string, keys: string, to: (() => void) | null): MenuAction => ({
    label,
    keys: systemText(keys, mac),
    disabled: to === null,
    onSelect: () => to?.(),
  });
  const fold: MenuAction = { label: open ? "Fold" : "Open", keys: open ? "←" : "→", onSelect: () => onFold(open) };
  const moves = nudge ? [move("Move up", "⌥↑", nudge.up), move("Move down", "⌥↓", nudge.down)] : [];
  if (block.heading?.kind !== "group") return moves.length > 0 ? [[fold], moves] : [[fold]];
  return [
    [fold],
    [{ label: "Rename", onSelect: () => groups.onNaming(block.id) }, ...moves],
    // What is in it stays in the list, so this isn't drawn as something lost.
    [{ label: "Remove group", onSelect: () => groups.remove(block.id) }],
  ];
}

/** A heading's own line: what folds it, and says what is under it. `focused` once its name was closed with a key. */
function Head(props: HeadingProps & { name: string; focused: boolean }) {
  const { block, heading, open, holds, vimKeys, drag, nudge, onFold, name, focused } = props;
  const { kind, workLeft } = heading;
  const head = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focused) head.current?.focus();
  }, [focused]);
  const onKeyDown = (e: KeyboardEvent) => {
    if (nudges(nudge, e) || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const folds = e.key === "ArrowLeft" || (vimKeys && e.key === "h");
    const opens = e.key === "ArrowRight" || (vimKeys && e.key === "l");
    if (!folds && !opens) return;
    e.preventDefault();
    if (folds === open) onFold(folds);
  };
  return (
    <ContextMenu
      className="kd-headed-line"
      top={{ kind: "title", title: name }}
      groups={headMenu(props)}
      {...(nudge && drag.source(null, block.id))}
    >
      <button
        ref={head}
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
        {kind === "group" && <GroupIcon />}
        <span className="kd-headed-name">
          {kind === "idle" ? (
            <>
              <b>{idleIn(block)}</b> <span>for over a day</span>
            </>
          ) : (
            name
          )}
        </span>
        {kind !== "idle" && (
          <span className="kd-headed-end">
            {open ? kind !== "branch" && block.rows.length : <Rings rows={block.rows} />}
            <WorkLeftMarks workLeft={workLeft} />
          </span>
        )}
      </button>
    </ContextMenu>
  );
}

const idleIn = (block: Block) => `${block.rows.length} idle`;

/**
 * A group's, a project's or a branch's heading, or the line over the idle ones (boards GP-list and WV-list), and what
 * stands under it unless it is folded.
 */
function Headed(props: HeadingProps & { children: ReactNode }) {
  const { block, heading, open, drag, lands, groups, children } = props;
  const { kind } = heading;
  const name = kind === "idle" ? `${idleIn(block)} for over a day` : heading.name;
  // The name's field is gone once a key closes it, and the keyboard goes on from the heading.
  const [byKey, setByKey] = useState(false);
  const onNamed = (next: string, keys: boolean) => {
    setByKey(keys);
    groups.onNaming(null);
    if (next !== heading.name) groups.rename(block.id, next);
  };
  const dragged = lands ? "gap" : "away";
  return (
    <section
      className="kd-headed"
      data-kind={kind}
      aria-label={name}
      data-row={block.id}
      data-dragged={drag.row === block.id ? dragged : undefined}
    >
      {kind === "group" && groups.naming === block.id ? (
        <div className="kd-headed-line">
          <div className="kd-headed-head" data-naming>
            <GroupIcon />
            <NameField name={heading.name} onDone={onNamed} />
          </div>
        </div>
      ) : (
        <Head {...props} name={name} focused={byKey} />
      )}
      {open && heading.empty && <p className="kd-headed-none">Drag a workspace here</p>}
      {open && children}
    </section>
  );
}

interface ListProps {
  order: Pick<RowOrder, "blocks" | "folded" | "onFold" | "nudge" | "lands">;
  groups: Groups;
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
export function WorkspaceList({ order, groups, shown, rail, vimKeys, mac, drag, draw }: ListProps) {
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
          {...{ block, heading: block.heading, vimKeys, mac, drag, groups }}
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
