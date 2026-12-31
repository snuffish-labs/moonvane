// A row of My work that nobody has touched for over a month (plan DO21, board my-untouched). It opens in place to ask
// whether it is still yours to do, and to let go of it.

import { UNREACHABLE, type Unsent, type WorkItemRow } from "@moonvane/azure-devops/protocol";
import { type ComponentProps, type KeyboardEvent, type ReactNode, useRef, useState } from "react";
import type { ItemsBridge } from "../../shared/ipc.js";
import { Button } from "../../ui/components/Button.js";
import type { MenuAction } from "../../ui/components/Menu.js";
import { isKey, useKeys } from "../bound-keys.js";
import { errorText } from "../error-text.js";
import { type Column, ListRow } from "../list/ListGroup.js";
import { TypeIcon } from "../parts/TypeIcon.js";
import { onGitHub } from "./host.js";
import { lettingGo, useChangeSheet, type Way } from "./item/Move.js";
import { RowToggle } from "./RowToggle.js";
import { asksFor } from "./sprint/keys.js";
import { ageSince } from "./when.js";

/** "2 November", with the year when it isn't this one. */
function dayOf(iso: string, now: number): string {
  const at = new Date(iso);
  const year = at.getFullYear() === new Date(now).getFullYear() ? {} : ({ year: "numeric" } as const);
  return at.toLocaleDateString("en-GB", { day: "numeric", month: "long", ...year });
}

const WAYS: Record<string, Way> = { b: "backlog", x: "finished" };
/** Where a key by itself sends the item: B and X, which can't change. */
const wayOf = (e: KeyboardEvent) => (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey ? undefined : WAYS[e.key]);

/** What you asked of an old item, by its key, until the sheet shows it; `error` says why it can't. */
type Asked = { key: string; way: Way; error: string | null };

/** Letting go of old items: each is read when you ask, and only Send on `sheet` sends the move. */
export function useLetGo(props: {
  items: Pick<ItemsBridge, "read" | "states" | "sprints" | "move" | "edit" | "people" | "linkables">;
  onLate: (why: string) => void;
  onClosed: () => void;
  /** Whether you are still in the list, and not in something that opened over it. */
  here: () => boolean;
  /** Your changes that wait to go out. */
  unsent: readonly Unsent[];
}) {
  const { items, onLate, onClosed, here, unsent } = props;
  const [asked, setAsked] = useState<Asked | null>(null);
  // Only what was asked last, of a row that is still open, brings the sheet.
  const turn = useRef(0);
  const { ask, sheet } = useChangeSheet({
    items,
    // Main moves only an item it has read with this sign-in, so Try again needs it read.
    onChanged: (item) => {
      items.read(item).catch((err: unknown) => {
        // Without network the move waits, which the Work area shows.
        if (errorText(err) !== UNREACHABLE) onLate(`Couldn't read #${item.id} again: ${errorText(err)}`);
      });
    },
    onLate,
    onClosed,
  });
  const forget = () => {
    turn.current += 1;
    setAsked(null);
  };
  const letGo = (key: string, { organization, id }: WorkItemRow, way: Way) => {
    if (asked?.key === key && asked.way === way && asked.error === null) return;
    forget();
    const mine = turn.current;
    setAsked({ key, way, error: null });
    lettingGo(items, { organization, id }, way, unsent).then(
      (asking) => {
        if (mine !== turn.current) return;
        setAsked(null);
        if (here()) ask(asking);
      },
      (err: unknown) => mine === turn.current && setAsked({ key, way, error: errorText(err) }),
    );
  };
  return { asked, letGo, forget, sheet };
}

export function OldRow(props: {
  item: WorkItemRow;
  now: number;
  columns: readonly Column[];
  /** What its second line says after its number. */
  note: ReactNode;
  picked: boolean;
  /** Whether the picked row's item shows beside the list, so one click only picks. */
  beside: boolean;
  /** Whether the row says its team or repository. */
  named: boolean;
  open: boolean;
  onPick: () => void;
  onToggle: (open: boolean) => void;
  /** Opens the item's page. */
  onOpen: () => void;
  /** It is still yours: it goes back among the others until it changes. */
  onKeep: () => void;
  /** Asks on a sheet before it goes to the backlog, or loses you on GitHub, or is finished. */
  onLetGo: (way: Way) => void;
  /** What was asked of this row and hasn't come to a sheet. */
  asked: Asked | null;
  /** The key that starts a session. */
  onStart: (e: KeyboardEvent) => void;
  /** Its right-click menu, with what the open row offers. */
  menuWith: (own: readonly MenuAction[]) => NonNullable<ComponentProps<typeof ListRow>["menu"]>;
}) {
  const {
    item,
    now,
    columns,
    note,
    picked,
    beside,
    named,
    open,
    onPick,
    onToggle,
    onOpen,
    onKeep,
    onLetGo,
    asked,
    onStart,
    menuWith,
  } = props;
  const chips = useKeys();
  const ways = [
    { way: "backlog", label: onGitHub(item) ? "Take me off…" : "Move to the backlog…", key: "B" },
    { way: "finished", label: onGitHub(item) ? "Close as not planned…" : "Close it…", key: "X" },
  ] as const;
  const keepKey = chips("devops.keep");
  // Their keys act only on an open row.
  const menu = menuWith([
    ...ways.map(({ way, label, key }) => ({
      label,
      ...(open && { keys: key }),
      onSelect: () => {
        // The open row says when it can't go there.
        if (!open) onToggle(true);
        onLetGo(way);
      },
    })),
    { label: "Keep it", ...(open && { keys: keepKey }), onSelect: onKeep },
  ]);
  const onKey = (e: KeyboardEvent) => {
    const toggle = asksFor(e);
    const way = wayOf(e);
    if (toggle) {
      e.preventDefault();
      if (toggle === "close") e.currentTarget.querySelector<HTMLElement>(".kd-list-title")?.focus();
      onToggle(toggle === "open");
    } else if (open && (way || isKey(e.nativeEvent, "devops.keep")) && !e.repeat) {
      e.preventDefault();
      if (way) onLetGo(way);
      else onKeep();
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
      under={{ place: named ? item.project : null, note }}
      picked={picked}
      onFocus={onPick}
      onOpen={onOpen}
      onPick={beside ? onPick : undefined}
      onKeyDown={onKey}
      columns={columns}
      cells={[ageSince(item.changed, now)]}
      menu={menu}
      body={
        open ? (
          <div className="kd-work-old">
            <p>Is this still yours to do? Nothing has happened since {dayOf(item.changed, now)}.</p>
            <div className="kd-work-ways">
              {ways.map(({ way, label, key }) => (
                <Button key={way} variant="secondary" kbd={key} onClick={() => onLetGo(way)}>
                  {label}
                </Button>
              ))}
              <Button variant="quiet" kbd={keepKey} onClick={onKeep}>
                Keep it
              </Button>
            </div>
            {asked && (
              <p role={asked.error === null ? "status" : "alert"}>
                {asked.error === null
                  ? onGitHub(item)
                    ? "Reading the issue…"
                    : "Reading where it can go…"
                  : `Nothing was sent. ${asked.error}`}
              </p>
            )}
          </div>
        ) : null
      }
    />
  );
}
