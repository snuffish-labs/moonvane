// A row of My work that nobody has touched for over a month (plan DO21, board my-untouched). It opens in place to ask
// whether it is still yours to do.

import type { WorkItemRow } from "@moonvane/azure-devops/protocol";
import type { KeyboardEvent } from "react";
import { Button } from "../../ui/components/Button.js";
import { type Column, ListRow } from "../list/ListGroup.js";
import { RowToggle } from "./RowToggle.js";
import { asksFor } from "./sprint/keys.js";
import { TypeIcon } from "./TypeIcon.js";
import { ageSince } from "./when.js";

/** "2 November", with the year when it isn't this one. */
function dayOf(iso: string, now: number): string {
  const at = new Date(iso);
  const year = at.getFullYear() === new Date(now).getFullYear() ? {} : ({ year: "numeric" } as const);
  return at.toLocaleDateString("en-GB", { day: "numeric", month: "long", ...year });
}

export function OldRow(props: {
  item: WorkItemRow;
  now: number;
  columns: readonly Column[];
  /** The cells before the last, which says when the item last changed. */
  cells: readonly (string | null)[];
  picked: boolean;
  open: boolean;
  onPick: () => void;
  onToggle: (open: boolean) => void;
  /** Opens the item's page. */
  onOpen: () => void;
  /** It is still yours: it goes back among the others until it changes. */
  onKeep: () => void;
  /** S. */
  onStart: (e: KeyboardEvent) => void;
}) {
  const { item, now, columns, cells, picked, open, onPick, onToggle, onOpen, onKeep, onStart } = props;
  const onKey = (e: KeyboardEvent) => {
    const asked = asksFor(e);
    if (asked) {
      e.preventDefault();
      if (asked === "close") e.currentTarget.querySelector<HTMLElement>(".kd-list-title")?.focus();
      onToggle(asked === "open");
    } else if (open && e.key === "y" && !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.repeat)) {
      e.preventDefault();
      onKeep();
    } else onStart(e);
  };
  return (
    <ListRow
      icon={
        <span className="kd-sprint-mark">
          <RowToggle title={item.title} open={open} onToggle={onToggle} />
          <TypeIcon type={item.type} />
        </span>
      }
      title={item.title}
      number={`#${item.id}`}
      picked={picked}
      onFocus={onPick}
      onOpen={onOpen}
      onKeyDown={onKey}
      columns={columns}
      cells={[...cells, ageSince(item.changed, now)]}
      body={
        open ? (
          <div className="kd-work-old">
            <p>Is this still yours to do? Nothing has happened since {dayOf(item.changed, now)}.</p>
            <div className="kd-work-ways">
              <Button variant="secondary" kbd="Y" onClick={onKeep}>
                Keep it
              </Button>
            </div>
          </div>
        ) : null
      }
    />
  );
}
