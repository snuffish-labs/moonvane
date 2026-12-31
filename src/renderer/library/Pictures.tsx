// The Library as pictures (board LB-library-pictures): each shelf's templates as cards, each with its surface drawn small.

import { type KeyboardEvent, type ReactNode, useId } from "react";
import type { MenuAction, MenuSubmenu } from "../../ui/components/Menu.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { Drawn } from "./Drawn.js";
import { type Group, type Row, usedAgo } from "./shelves.js";
import type { Source } from "./TemplatePanel.js";

/** The card a row above or below `from`, nearest to it sideways; the next or previous one where nothing is laid out. */
function inRow(cards: readonly HTMLElement[], from: number, by: -1 | 1): HTMLElement | undefined {
  const at = cards[from]?.getBoundingClientRect();
  if (!at) return undefined;
  if (at.width === 0 && at.height === 0) return cards[from + by];
  const past = cards
    .map((card) => ({ card, box: card.getBoundingClientRect() }))
    .filter(({ box }) => (box.top - at.top) * by > 1);
  const nearest = Math.min(...past.map(({ box }) => Math.abs(box.top - at.top)));
  const row = past.filter(({ box }) => Math.abs(box.top - at.top) - nearest < 1);
  row.sort((a, b) => Math.abs(a.box.left - at.left) - Math.abs(b.box.left - at.left));
  return row[0]?.card;
}

const SIDE: Record<string, -1 | 1> = { h: -1, ArrowLeft: -1, l: 1, ArrowRight: 1 };
const DOWN: Record<string, -1 | 1> = { k: -1, ArrowUp: -1, j: 1, ArrowDown: 1 };

/** H and L go to the card before and after, J and K to the one below and above. */
function gridKey(e: KeyboardEvent<HTMLElement>): void {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const cards = [...e.currentTarget.querySelectorAll<HTMLElement>(".kd-library-card-name")];
  const from = cards.findIndex((card) => card === e.target);
  const [side, down] = [SIDE[e.key], DOWN[e.key]];
  if (from < 0 || (side === undefined && down === undefined)) return;
  // The window's own J and K would go card by card.
  e.preventDefault();
  const to = side !== undefined ? cards[from + side] : down !== undefined ? inRow(cards, from, down) : undefined;
  to?.focus();
}

function Card(props: {
  row: Row;
  picked: boolean;
  now: number;
  source: Source | undefined;
  onPick: () => void;
  menu: readonly (readonly (MenuAction | MenuSubmenu)[])[];
}) {
  const { row, picked, now, source, onPick, menu } = props;
  const { name, when, used, problem } = row.template;
  const id = useId();
  return (
    <ContextMenu
      className="kd-library-card"
      data-picked={picked || undefined}
      top={{ kind: "none", label: name }}
      groups={menu}
    >
      {/* Only a picture: nothing in it takes the pointer, the focus or a screen reader's words. */}
      <div className="kd-library-picture" aria-hidden="true" inert>
        {problem ? (
          <span className="kd-library-picture-none">Has a mistake</span>
        ) : (
          source && "source" in source && <Drawn source={source.source} macros={row.macros} />
        )}
      </div>
      <button
        type="button"
        className="kd-library-card-name"
        aria-current={picked || undefined}
        aria-describedby={id}
        tabIndex={picked ? 0 : -1}
        data-view-focus={picked || undefined}
        onFocus={onPick}
        onClick={onPick}
      >
        {name}
      </button>
      <span id={id} className="kd-library-card-words">
        <span className="kd-library-card-when">{when}</span>
        <span className="kd-library-card-used">{usedAgo(used, now)}</span>
      </span>
    </ContextMenu>
  );
}

export function Pictures(props: {
  groups: readonly Group[];
  shown: Row | undefined;
  now: number;
  sources: ReadonlyMap<string, Source>;
  /** What a shelf says in place of templates it can't show. */
  notes: (group: Group) => ReactNode;
  onPick: (row: Row) => void;
  menuOf: (row: Row) => readonly (readonly (MenuAction | MenuSubmenu)[])[];
}) {
  const { groups, shown, now, sources, notes, onPick, menuOf } = props;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the cards' names are the controls; their keys act from here.
    <div className="kd-library-pictures" data-nav-list=".kd-library-card-name" onKeyDown={gridKey}>
      {groups.map((group) => (
        <section key={group.tab} className="kd-library-shelf" aria-label={group.title}>
          <h2 className="kd-list-caps">
            {group.title}, {group.rows.length}
          </h2>
          {notes(group)}
          <div className="kd-library-cards">
            {group.rows.map((row) => (
              <Card
                key={row.key}
                row={row}
                picked={row.key === shown?.key}
                now={now}
                source={sources.get(row.key)}
                onPick={() => onPick(row)}
                menu={menuOf(row)}
              />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
