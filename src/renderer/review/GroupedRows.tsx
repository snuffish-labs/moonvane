// Rows in groups that stand in the file list's place: the findings of a review (plan RV2), and Claude's answers to yours
// (plan RV4).

import { type KeyboardEvent, type ReactNode, useEffect, useRef } from "react";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";

/** A row's file name, cut where there is no room for it, and its line, which never is. */
function PlaceOf({ path, place }: { path: string; place: string }) {
  const line = /:\d+$/.exec(place)?.[0] ?? "";
  return (
    <span className="kd-listed-place" title={path}>
      <span>{place.slice(0, place.length - line.length)}</span>
      {line}
    </span>
  );
}

export type GroupedRow = {
  key: string;
  title: string;
  path: string;
  /** Its file's name and line. */
  place: string;
  /** What stands at the right of its place. */
  end?: string;
  /** What its menu says of where it is. */
  at: string;
  /** Nothing is left to do with it. */
  isDone: boolean;
  /** A tick before it, for what is picked with it. */
  tick?: { label: string; isOn: boolean; onTick: (on: boolean) => void };
  menu: MenuAction[][];
  onPick: (from: Element) => void;
};

/** Each group under its `head`, with ↑ and ↓ between the rows. A group without rows doesn't show. */
export function GroupedRows(props: {
  groups: readonly { key: string; head: ReactNode; rows: readonly GroupedRow[] }[];
  /** The key of the row shown or gone to last. */
  current: string | null;
  /** Where picking only shows a row's own, the row you are on is the one shown, which the keys act on. */
  picksOnMove: boolean;
}) {
  const { groups, current, picksOnMove } = props;
  const list = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: another current row is why it scrolls.
  useEffect(() => {
    list.current?.querySelector("[aria-current]")?.scrollIntoView?.({ block: "nearest" });
  }, [current]);
  const onKeyDown = (e: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step === undefined || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    const rows = [...(list.current?.querySelectorAll<HTMLElement>(".kd-listed-row") ?? [])];
    const next = rows[rows.indexOf(document.activeElement as HTMLElement) + step];
    if (!next) return;
    e.preventDefault();
    e.stopPropagation();
    next.focus();
    if (picksOnMove) next.click();
  };
  const buttonOf = (r: GroupedRow) => (
    <button
      type="button"
      className="kd-listed-row"
      aria-current={r.key === current || undefined}
      data-listed={r.key}
      data-done={r.isDone || undefined}
      onClick={(e) => r.onPick(e.currentTarget)}
    >
      {r.title}
      <span className="kd-listed-where">
        <PlaceOf path={r.path} place={r.place} />
        {r.end && <span className="kd-listed-end">{r.end}</span>}
      </span>
    </button>
  );
  const rowOf = (r: GroupedRow) => {
    const { tick } = r;
    if (!tick) return buttonOf(r);
    return (
      <div className="kd-listed-ticked">
        <input
          type="checkbox"
          aria-label={tick.label}
          checked={tick.isOn}
          onChange={(e) => tick.onTick(e.target.checked)}
        />
        {buttonOf(r)}
      </div>
    );
  };
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: ↑ and ↓ between its rows, which are buttons
    <div ref={list} className="kd-listed" onKeyDown={onKeyDown}>
      {groups.map(
        (g) =>
          g.rows.length > 0 && (
            <section key={g.key}>
              <h3 className="kd-listed-group">
                {g.head}
                {g.rows.length}
              </h3>
              <ul>
                {g.rows.map((r) => (
                  <li key={r.key}>
                    {r.menu.length === 0 ? (
                      rowOf(r)
                    ) : (
                      <ContextMenu
                        className="kd-listed-menu"
                        top={{ kind: "title", title: r.path, at: r.at }}
                        groups={r.menu}
                      >
                        {rowOf(r)}
                      </ContextMenu>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          ),
      )}
    </div>
  );
}
