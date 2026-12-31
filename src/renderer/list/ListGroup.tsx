// A list in groups (DESIGN.md "List in groups"): each group's name with its count, and its rows beside it. The
// columns are the list's own: a view names them in its `columns`, and every group of it lines up. A row can hold more
// than its title and cells, so a pull request's row and a work item's fit alike.

import { ChevronRight } from "lucide-react";
import {
  type ComponentProps,
  type KeyboardEventHandler,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
  useId,
  useRef,
} from "react";
import { Button } from "../../ui/components/Button.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { clicks } from "./clicks.js";
import "./list.css";

/** What a cell shows, which says how it is set: words, a number in mono at the right, or an action. */
export type Column = {
  name: string;
  /** Its width as a grid track, such as `64px`; `narrow` in a list under 1100 px and `ultra` from 1500 px. */
  width: string;
  narrow?: string;
  ultra?: string;
  numeric?: boolean;
  /** Left out when the list is narrower than 1100 px, or than 1500 px. */
  wideOnly?: boolean;
  ultraOnly?: boolean;
  /** Its name isn't written over it: what it holds says it. */
  quiet?: boolean;
};

/** The grid tracks of `columns`, after the row's icon and its title. */
const tracks = (mark: string, title: string, widths: readonly string[]) => `${mark} ${title} ${widths.join(" ")}`;

const shown = (c: Column) => ({
  "data-numeric": c.numeric,
  "data-wide-only": c.wideOnly,
  "data-ultra-only": c.ultraOnly,
});

export function GroupedList(props: {
  columns: readonly Column[];
  /** How wide the icon's own column is, for rows with more than one there. */
  mark?: string;
  /** The title's grid track, where another column needs the room more. */
  title?: string;
  /** A long title takes two lines before it is cut. */
  roomy?: boolean;
  children: ReactNode;
}) {
  const { columns, mark = "var(--ring-md)", title = "minmax(34%, 1fr)", roomy, children } = props;
  const style = {
    "--kd-list-mark": mark,
    "--kd-list-columns": tracks(
      mark,
      title,
      columns.filter((c) => !c.ultraOnly).map((c) => c.width),
    ),
    "--kd-list-narrow": tracks(
      mark,
      title,
      columns.filter((c) => !c.wideOnly && !c.ultraOnly).map((c) => c.narrow ?? c.width),
    ),
    "--kd-list-ultra": tracks(
      mark,
      title,
      columns.map((c) => c.ultra ?? c.width),
    ),
  } as React.CSSProperties;
  return (
    <div className="kd-list" data-roomy={roomy || undefined} style={style} data-nav-list=".kd-list-title">
      {columns.some((c) => !c.quiet) && (
        <div className="kd-list-head">
          <span />
          <span />
          {columns.map((c) => (
            <span key={c.name} {...shown(c)}>
              {!c.quiet && c.name}
            </span>
          ))}
        </div>
      )}
      {children}
    </div>
  );
}

/** Says that a line opens, and whether it is open. */
export const Chevron = ({ open }: { open: boolean }) => (
  <ChevronRight className="kd-list-chevron" data-open={open || undefined} aria-hidden="true" />
);

/** Keeps the count glued to the last word so narrow group columns never orphan `, 2` on a line of its own. */
function GroupLabel({ title, count }: { title: string; count: number }) {
  const trimmed = title.trimEnd();
  const space = trimmed.lastIndexOf(" ");
  const tail = `${trimmed.slice(space + 1)}, ${count}`;
  if (space < 0) return <span className="kd-list-tail">{tail}</span>;
  return (
    <>
      {trimmed.slice(0, space + 1)}
      <span className="kd-list-tail">{tail}</span>
    </>
  );
}

export function ListGroup(props: {
  title: string;
  count: number;
  /** What stands before the title, such as a ring that says the group waits on you. */
  icon?: ReactNode;
  /** Its ?, while help is on. */
  help?: ReactNode;
  /** Folds the group to its `ListFold` line; without it the group is always open. */
  onFold?: () => void;
  children: ReactNode;
}) {
  const { title, count, icon, help, onFold, children } = props;
  const id = useId();
  const label = (
    <span id={id}>
      <GroupLabel title={title} count={count} />
    </span>
  );
  return (
    <section className="kd-list-group" aria-labelledby={id}>
      <div className="kd-list-group-name">
        {(onFold || icon) && <span className="kd-list-mark">{onFold ? <Chevron open /> : icon}</span>}
        <h2 className="kd-list-caps">
          {onFold ? (
            <button type="button" aria-expanded="true" onClick={onFold}>
              {label}
            </button>
          ) : (
            label
          )}
          {help}
        </h2>
      </div>
      <ul className="kd-list-rows">{children}</ul>
    </section>
  );
}

/** Groups folded to a line each, under a name of their own when they have one. */
export function ListFolds({ title, children }: { title?: string; children: ReactNode }) {
  const id = useId();
  const rows = <ul className="kd-list-rows">{children}</ul>;
  if (!title) return rows;
  return (
    <section className="kd-list-group" aria-labelledby={id}>
      <div className="kd-list-group-name">
        <h2 id={id} className="kd-list-caps">
          {title}
        </h2>
      </div>
      {rows}
    </section>
  );
}

/** A folded group: how many it holds, and what matters in it. */
export function ListFold(props: {
  title: string;
  note: string;
  picked: boolean;
  onFocus: () => void;
  onOpen: () => void;
}) {
  const { title, note, picked, onFocus, onOpen } = props;
  return (
    <li>
      <div className="kd-list-row kd-list-fold">
        <Chevron open={false} />
        <span className="kd-list-name">
          <button
            type="button"
            className="kd-list-title"
            aria-expanded="false"
            tabIndex={picked ? 0 : -1}
            data-view-focus={picked || undefined}
            onFocus={onFocus}
            onClick={onOpen}
          >
            {title}
          </button>
          <span className="kd-list-note">{note}</span>
        </span>
      </div>
    </li>
  );
}

/** Rows to take in one go: a line that says so, with its button, over the rows as one block. */
export function ListTogether(props: {
  title: string;
  /** What the button does, which the line does too. */
  action: string;
  picked: boolean;
  onFocus: () => void;
  onOpen: () => void;
  /** The `ListRow`s it takes. */
  children: ReactNode;
}) {
  const { title, action, picked, onFocus, onOpen, children } = props;
  const id = useId();
  return (
    <li data-open="" data-picked={picked || undefined}>
      <div className="kd-list-row kd-list-together">
        <span className="kd-list-name">
          <button
            type="button"
            className="kd-list-title"
            aria-describedby={id}
            aria-current={picked || undefined}
            tabIndex={picked ? 0 : -1}
            data-view-focus={picked || undefined}
            onFocus={onFocus}
            onClick={onOpen}
          >
            {title}
          </button>
        </span>
        <Button id={id} variant="primary" tabIndex={-1} {...(picked ? { kbd: "↵" } : {})} onClick={onOpen}>
          {action}
        </Button>
      </div>
      <ul className="kd-list-within">{children}</ul>
    </li>
  );
}

/** One row: `cells` in the order of the list's columns. Its title is a button that the whole row answers to. */
export function ListRow(props: {
  icon: ReactNode;
  title: string;
  /** The title with what you looked for marked in it, while you look for something. */
  marked?: ReactNode;
  /** Its number as Azure DevOps writes one, such as `!1482`. */
  number: string;
  /** Gives the row a second line, under the title: where it belongs, in bold (null: the list says it), its number and `note`. */
  under?: { place: string | null; note: ReactNode };
  /** The row that Tab lands on, and that has focus as the view opens. */
  picked: boolean;
  onFocus: () => void;
  onOpen: () => void;
  /** What one click does in a list that shows its picked row beside it; a double-click and ↵ open. */
  onPick?: (() => void) | undefined;
  /** The row's own keys, besides ↵. */
  onKeyDown?: KeyboardEventHandler;
  columns: readonly Column[];
  /** Undefined for a column the row has nothing for: in the first one, the title takes its room. */
  cells: readonly ReactNode[];
  /** What shows under the row on the list's columns while it is open, and null while it is closed. */
  body?: ReactElement | null;
  /** Its right-click menu. */
  menu?: Pick<ComponentProps<typeof ContextMenu>, "top" | "groups">;
}) {
  const { icon, title, marked, number, under, picked, onFocus, onOpen, onPick, onKeyDown } = props;
  const { columns, cells, body, menu } = props;
  const id = useId();
  const focus = {
    // Its name is the title; the rest of the row follows it, for who hears the row instead of seeing it.
    "aria-describedby": [under ? `${id}u` : `${id}n`, ...cells.map((_, i) => `${id}${i}`)].join(" "),
    "aria-current": picked || undefined,
    "aria-expanded": body === undefined ? undefined : body !== null,
    tabIndex: picked ? 0 : -1,
    "data-view-focus": picked || undefined,
    onFocus,
  };
  const name = useRef<HTMLButtonElement>(null);
  const pressed = clicks(onOpen, onPick);
  const onTooltip = (e: MouseEvent) => e.target instanceof Element && e.target.closest("[title]") !== null;
  const onCell = (e: MouseEvent) => {
    if (!onTooltip(e)) return;
    // A click here doesn't focus the title as one on it does, and the row's keys act where the focus is.
    name.current?.focus();
    pressed.onClick(e);
  };
  const handedOn = {
    onClick: onCell,
    onDoubleClick: (e: MouseEvent) => onTooltip(e) && pressed.onDoubleClick?.(),
  };
  const spans = cells[0] === undefined;
  const numbered = (
    <span id={`${id}n`} className="kd-list-number">
      {number}
    </span>
  );
  const row = (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the title is the control, as for a cell. */}
      <span className="kd-list-mark" {...handedOn}>
        {icon}
      </span>
      <span className="kd-list-name" data-spans={spans || undefined}>
        <button ref={name} type="button" className="kd-list-title" title={title} {...pressed} {...focus}>
          {marked || title}
        </button>
        {!under && numbered}
        {under && (
          <span id={`${id}u`} className="kd-list-under">
            {under.place !== null && (
              <>
                <span className="kd-list-place">{under.place}</span>{" "}
              </>
            )}
            {numbered}{" "}
            {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the title is the control, as for a cell. */}
            <span className="kd-list-cell" {...handedOn}>
              {under.note}
            </span>
          </span>
        )}
      </span>
      {columns.map(
        (c, i) =>
          !(spans && i === 0) && (
            // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the title is the control, by key too; a cell with a tooltip stands over it and hands its click on.
            <span key={c.name} id={`${id}${i}`} className="kd-list-cell" {...handedOn} {...shown(c)}>
              {cells[i]}
            </span>
          ),
      )}
    </>
  );
  return (
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: the row's keys act from any control in it.
    <li data-picked={picked || undefined} data-open={body ? "" : undefined} onKeyDown={onKeyDown}>
      {menu ? (
        <ContextMenu className="kd-list-row" {...menu}>
          {row}
        </ContextMenu>
      ) : (
        <div className="kd-list-row">{row}</div>
      )}
      {body && <div className="kd-list-body">{body}</div>}
    </li>
  );
}
