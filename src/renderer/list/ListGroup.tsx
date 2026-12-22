// A list in groups (DevOps board parts, plan DO2): each group's heading with its count, then its rows on one tile. The
// columns are the list's own: a view names them in its `columns`, and every group of it lines up. A row can hold more
// than its title and cells, so a pull request's row fits too.

import { type ReactNode, useId } from "react";
import "./list.css";

/** What a cell shows, which says how it is set: words, a number in mono at the right, or an action. */
export type Column = {
  name: string;
  /** Its width as a grid track, such as `64px`. */
  width: string;
  numeric?: boolean;
  /** Left out when the list is narrower than 960 px. */
  wideOnly?: boolean;
};

/** The grid tracks of `columns`, after the row's icon and its title. */
const tracks = (columns: readonly Column[]) => `var(--ring-md) minmax(0, 1fr) ${columns.map((c) => c.width).join(" ")}`;

export function GroupedList(props: { columns: readonly Column[]; children: ReactNode }) {
  const { columns, children } = props;
  const style = {
    "--kd-list-columns": tracks(columns),
    "--kd-list-narrow": tracks(columns.filter((c) => !c.wideOnly)),
  } as React.CSSProperties;
  return (
    <div className="kd-list" style={style} data-nav-list=".kd-list-title">
      {children}
    </div>
  );
}

/** A group: `heads` are the columns' names, which only the list's first group shows. */
export function ListGroup(props: {
  title: string;
  count: number;
  heads: readonly Column[] | null;
  children: ReactNode;
}) {
  const { title, count, heads, children } = props;
  const id = useId();
  return (
    <section className="kd-list-group" aria-labelledby={id}>
      <div className="kd-list-head">
        <h2 id={id} className="kd-list-caps">
          {title}, {count}
        </h2>
        {heads?.map((c) => (
          <span key={c.name} data-numeric={c.numeric} data-wide-only={c.wideOnly}>
            {c.name}
          </span>
        ))}
      </div>
      <ul className="kd-list-rows">{children}</ul>
    </section>
  );
}

/** One row: `cells` in the order of the list's columns. Its title is a link that the whole row answers to. */
export function ListRow(props: {
  icon: ReactNode;
  title: string;
  /** Its number as Azure DevOps writes it, such as `#9012`. */
  number: string;
  href: string;
  /** The row that Tab lands on, and that has focus as the view opens. */
  picked: boolean;
  onFocus: () => void;
  columns: readonly Column[];
  cells: readonly ReactNode[];
}) {
  const { icon, title, number, href, picked, onFocus, columns, cells } = props;
  return (
    <li className="kd-list-row">
      {icon}
      <span className="kd-list-name">
        <a
          className="kd-list-title"
          href={href}
          target="_blank"
          rel="noreferrer"
          tabIndex={picked ? 0 : -1}
          data-view-focus={picked || undefined}
          onFocus={onFocus}
        >
          {title}
        </a>{" "}
        <span className="kd-list-number">{number}</span>
      </span>
      {columns.map((c, i) => (
        <span key={c.name} className="kd-list-cell" data-numeric={c.numeric} data-wide-only={c.wideOnly}>
          {cells[i]}
        </span>
      ))}
    </li>
  );
}
