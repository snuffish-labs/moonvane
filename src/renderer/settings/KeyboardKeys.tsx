// Settings › Keyboard's list of every key, a group for each tab of the `?` sheet, each key in a box that changes it (boards
// SF-keyboard and KB-keys).

import { type ReactNode, useEffect, useRef } from "react";
import { DEFAULT_KEYS, type ShortcutId } from "../../shared/default-keys.js";
import { type KeyMap, systemText } from "../../shared/key-map.js";
import type { Fixed, Holder } from "../../shared/shortcut-list.js";
import { Button } from "../../ui/components/Button.js";
import type { Shortcut, ShortcutGroup } from "../shortcuts/shortcut-groups.js";
import { type KeyChanges, leaves, useKeyBox } from "./KeyBox.js";

const WHY: Record<Fixed, string> = {
  app: "Same in every app",
  go: "↵ always goes ahead",
  together: "These go together",
  two: "Keys one after the other",
  typed: "Typed in the text",
};

/** The row to go to, and what to do once you leave it. */
export type KeyGoal = { row: Holder | null; onLeft: () => void };

/** What is over the list: how to change a key, how many you did, and what acts on them all. */
export function KeysIntro({ keys, onReset, onOpen }: { keys: KeyMap; onReset: () => void; onOpen: () => void }) {
  const changed = (Object.keys(DEFAULT_KEYS) as ShortcutId[]).filter((id) => keys[id] !== DEFAULT_KEYS[id]).length;
  return (
    <div className="kd-key-bar">
      <p className="kd-settings-note">Press a key's box to change it. A key without a box is fixed.</p>
      {changed > 0 && <span className="kd-key-why">{changed} changed</span>}
      <AllKeys onReset={onReset} onOpen={onOpen} />
    </div>
  );
}

/** What acts on every key at once. */
export function AllKeys({ onReset, onOpen }: { onReset: () => void; onOpen: () => void }) {
  return (
    <>
      <Button variant="quiet" onClick={onReset}>
        Reset all
      </Button>
      <Button variant="quiet" onClick={onOpen}>
        Open keys.json
      </Button>
    </>
  );
}

/** Every key by where it works, or what a search found of them. `everywhere` stands over the keys that work everywhere. */
export function KeyGroups({
  groups,
  changes,
  goal,
  everywhere,
}: {
  groups: ShortcutGroup[];
  changes: KeyChanges;
  goal: KeyGoal;
  everywhere?: ReactNode;
}) {
  return groups
    .flatMap(({ title: tab, rows, sub }) => [
      { title: tab as string, tab, rows: rows.slice(0, sub?.from) },
      ...(sub ? [{ title: `${tab}, ${sub.title}`, tab, rows: rows.slice(sub.from) }] : []),
    ])
    .filter((g) => g.rows.length > 0)
    .map((g) => (
      <div key={g.title} className="kd-settings-group">
        <h2 className="kd-settings-caps">{g.title}</h2>
        {g.title === "Everywhere" && everywhere}
        <Rows title={g.title} rows={g.rows} changes={changes} goal={goal.row?.tab === g.tab ? goal : null} />
      </div>
    ));
}

function Rows({
  title,
  rows,
  changes,
  goal,
}: {
  title: string;
  rows: Shortcut[];
  changes: KeyChanges;
  goal: KeyGoal | null;
}) {
  // The place itself, so going to the same row again goes there again.
  const goalOf = (name: string) =>
    goal?.row && systemText(goal.row.name, changes.mac) === name ? goal.row : undefined;
  // Once you leave the row, nothing brings you back to it.
  const onLeft = () => goal?.onLeft();
  return (
    <ul className="kd-key-rows" aria-label={title}>
      {rows.map((r) =>
        "id" in r ? (
          <ChangeableRow
            key={`${r.id} ${r.name}`}
            id={r.id}
            name={r.name}
            changes={changes}
            goal={goalOf(r.name)}
            onLeft={onLeft}
          />
        ) : (
          <FixedRow key={`${r.keys} ${r.name}`} {...r} goal={goalOf(r.name)} onLeft={onLeft} />
        ),
      )}
    </ul>
  );
}

function ChangeableRow({
  id,
  name,
  changes,
  goal,
  onLeft,
}: {
  id: ShortcutId;
  name: string;
  changes: KeyChanges;
  goal: Holder | undefined;
  onLeft: () => void;
}) {
  const { row, note, box, focus } = useKeyBox(id, name, changes);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `focus` only reads a ref.
  useEffect(() => {
    if (goal) focus();
  }, [goal]);
  return (
    <li
      className="kd-key-row"
      data-goal={goal && true}
      {...row}
      onBlur={(e) => {
        row.onBlur(e);
        if (goal && leaves(e)) onLeft();
      }}
    >
      <span className="kd-key-name">
        <span>{name}</span>
        {note}
      </span>
      {box}
    </li>
  );
}

function FixedRow({
  name,
  keys,
  why,
  goal,
  onLeft,
}: {
  name: string;
  keys: string;
  why: Fixed;
  goal: Holder | undefined;
  onLeft: () => void;
}) {
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (goal) row.current?.focus();
  }, [goal]);
  return (
    <li className="kd-key-row" ref={row} tabIndex={-1} data-goal={goal && true} onBlur={goal && onLeft}>
      <span className="kd-key-name">{name}</span>
      <span className="kd-key-why">{WHY[why]}</span>
      <span className="kd-key-fixed">{keys}</span>
    </li>
  );
}
