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

/** A card: its picture, its name, and two lines of words under that. */
export function Card(props: {
  name: string;
  words: ReactNode;
  /** When it was used or changed last, in the card's last line. */
  age: string;
  /** Its surface, or words that say why there is none. */
  picture: ReactNode;
  picked: boolean;
  onPick: () => void;
  /** What a double-click does, where that is more than to pick it. */
  onOpen?: () => void;
  menu: readonly (readonly (MenuAction | MenuSubmenu)[])[];
}) {
  const { name, words, age, picture, picked, onPick, onOpen, menu } = props;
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
        {picture}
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
        onDoubleClick={onOpen}
      >
        {name}
      </button>
      <span id={id} className="kd-library-card-words">
        <span className="kd-library-card-when">{words}</span>
        <span className="kd-library-card-used">{age}</span>
      </span>
    </ContextMenu>
  );
}

/** Shelves of cards, whose names the keys move through. */
export const CardShelves = ({ children }: { children: ReactNode }) => (
  // biome-ignore lint/a11y/noStaticElementInteractions: the cards' names are the controls; their keys act from here.
  <div className="kd-library-pictures" data-nav-list=".kd-library-card-name" onKeyDown={gridKey}>
    {children}
  </div>
);

/** A shelf's name over its cards. */
export const CardShelf = (props: { title: string; count: number; notes?: ReactNode; children: ReactNode }) => (
  <section className="kd-library-shelf" aria-label={props.title}>
    <h2 className="kd-list-caps">
      {props.title}, {props.count}
    </h2>
    {props.notes}
    <div className="kd-library-cards">{props.children}</div>
  </section>
);

/** A template's surface for its card; why there is none for one with a mistake. */
function pictureOf({ template, macros }: Row, source: Source | undefined): ReactNode {
  if (template.problem) return <span className="kd-library-picture-none">Has a mistake</span>;
  return source && "source" in source && <Drawn source={source.source} macros={macros} />;
}

export function Pictures(props: {
  groups: readonly Group[];
  shown: Row | undefined;
  now: number;
  sources: ReadonlyMap<string, Source>;
  /** What a template is for, or that a change to it waits. */
  saysOf: (row: Row) => string | null;
  /** What a shelf says in place of templates it can't show. */
  notes: (group: Group) => ReactNode;
  onPick: (row: Row) => void;
  menuOf: (row: Row) => readonly (readonly (MenuAction | MenuSubmenu)[])[];
}) {
  const { groups, shown, now, sources, saysOf, notes, onPick, menuOf } = props;
  return (
    <CardShelves>
      {groups.map((group) => (
        <CardShelf key={group.tab} title={group.title} count={group.rows.length} notes={notes(group)}>
          {group.rows.map((row) => (
            <Card
              key={row.key}
              name={row.template.name}
              words={saysOf(row)}
              age={usedAgo(row.template.used, now)}
              picture={pictureOf(row, sources.get(row.key))}
              picked={row.key === shown?.key}
              onPick={() => onPick(row)}
              menu={menuOf(row)}
            />
          ))}
        </CardShelf>
      ))}
    </CardShelves>
  );
}
