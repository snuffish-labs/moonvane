// What stands around the table you write in (board ME-table): a bar that adds a row, one that adds a column, and a handle
// on each of the two the caret is in, to move or delete it.

import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { GripHorizontal, GripVertical, Plus } from "lucide-react";
import type { Command } from "prosemirror-state";
import { deleteTable, isInTable, selectedRect } from "prosemirror-tables";
import type { EditorView } from "prosemirror-view";
import { useLayoutEffect, useRef, useState } from "react";
import { addColumn, addRow, moveColumn, moveRow, removeColumn, removeRow } from "./commands.js";

type Act = { name: string; run: Command; destructive?: true };

const COLUMN: Act[] = [
  { name: "Move left", run: moveColumn(-1) },
  { name: "Move right", run: moveColumn(1) },
  { name: "Delete column", run: removeColumn, destructive: true },
  { name: "Delete table", run: deleteTable, destructive: true },
];
const ROW: Act[] = [
  { name: "Move up", run: moveRow(-1) },
  { name: "Move down", run: moveRow(1) },
  { name: "Delete row", run: removeRow, destructive: true },
  { name: "Delete table", run: deleteTable, destructive: true },
];

type Of = "column" | "row";

function Handle(props: { view: EditorView; of: Of; open: boolean; onOpen: (open: boolean) => void }) {
  const { view, of, open, onOpen } = props;
  const Grip = of === "column" ? GripHorizontal : GripVertical;
  return (
    <Menu open={open} onOpenChange={onOpen}>
      <MenuTrigger
        className="kd-prose-handle"
        data-of={of}
        aria-label={`This ${of}`}
        title={`Move or delete this ${of}`}
      >
        <Grip size={14} aria-hidden="true" />
      </MenuTrigger>
      <MenuContent
        className="kd-ctx"
        aria-label={`This ${of}`}
        align="start"
        sideOffset={4}
        finalFocus="none"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") view.focus();
        }}
      >
        {(of === "column" ? COLUMN : ROW).map(({ name, run, destructive = false }) => (
          <MenuItem
            key={name}
            className="kd-ctx-item"
            value={name}
            destructive={destructive}
            disabled={!run(view.state)}
            onSelect={() => {
              run(view.state, view.dispatch, view);
              view.focus();
            }}
          >
            <span className="kd-ctx-label">{name}</span>
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  );
}

export function TableTools({ view }: { view: EditorView }) {
  const ref = useRef<HTMLDivElement>(null);
  const [inside, setInside] = useState(false);
  const [open, setOpen] = useState<Of | null>(null);
  const { state } = view;
  const shows = isInTable(state) && (view.hasFocus() || inside || open !== null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !isInTable(view.state)) return;
    const { tableStart, map, left, top } = selectedRect(view.state);
    const place = view.nodeDOM(tableStart - 1);
    const cell = view.nodeDOM(tableStart + (map.map[top * map.width + left] ?? 0));
    const around = el.offsetParent?.getBoundingClientRect();
    if (!(place instanceof HTMLElement) || !(cell instanceof HTMLElement) || !around) return;
    const table = place.querySelector("table")?.getBoundingClientRect() ?? place.getBoundingClientRect();
    const [frame, at] = [place.getBoundingClientRect(), cell.getBoundingClientRect()];
    el.style.left = `${frame.left - around.left}px`;
    el.style.top = `${table.top - around.top}px`;
    // A wide table scrolls in its place, and what stands around it stays at the edge.
    el.style.width = `${Math.min(table.width, frame.width)}px`;
    el.style.height = `${table.height}px`;
    const middle = Math.min(Math.max((at.left + at.right) / 2 - frame.left, 0), frame.width);
    el.style.setProperty("--column", `${middle}px`);
    el.style.setProperty("--row", `${(at.top + at.bottom) / 2 - table.top}px`);
  });
  if (!shows) return null;
  const add = (name: string, run: Command, of: "column" | "row") => (
    <button
      type="button"
      className="kd-prose-bar"
      data-of={of}
      aria-label={name}
      title={name}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => {
        run(view.state, view.dispatch, view);
        view.focus();
      }}
    >
      <Plus size={14} aria-hidden="true" />
    </button>
  );
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only sees that one of its buttons has the focus, and an Esc there
    <div
      ref={ref}
      className="kd-prose-around"
      onFocus={() => setInside(true)}
      onBlur={() => setInside(false)}
      onKeyDown={(e) => {
        // A menu that just opened doesn't have the focus yet, and the Esc is still its own, not the field's.
        if (e.key !== "Escape" || open === null) return;
        e.preventDefault();
        e.stopPropagation();
        setOpen(null);
        view.focus();
      }}
    >
      {(["column", "row"] as const).map((of) => (
        <Handle key={of} view={view} of={of} open={open === of} onOpen={(opens) => setOpen(opens ? of : null)} />
      ))}
      {add("Add a row", addRow, "row")}
      {add("Add a column", addColumn, "column")}
    </div>
  );
}
