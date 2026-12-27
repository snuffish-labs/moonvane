// Settings › Keyboard's list of every key, by the tabs of the `?` sheet, each in a box that changes it (boards KB-keys,
// KB-find and KB-everywhere).

import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { type ReactNode, useEffect, useRef } from "react";
import { DEFAULT_KEYS, type ShortcutId } from "../../shared/default-keys.js";
import { systemText } from "../../shared/key-map.js";
import type { Fixed, Tab } from "../../shared/shortcut-list.js";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { findShortcuts, type Shortcut, type ShortcutGroup } from "../shortcuts/shortcut-groups.js";
import { stepTabs } from "../tabs.js";
import { type KeyChanges, leaves, useKeyBox } from "./KeyBox.js";

const WHY: Record<Fixed, string> = {
  app: "Same in every app",
  go: "↵ always goes ahead",
  together: "These go together",
  two: "Keys one after the other",
  typed: "Typed in the text",
};

/** Where you are in the list: a tab, what you look for in all of them, and the row to go to, by its name. */
export type KeysAt = { tab: Tab; find: string; row?: string };
export const KEYS_START: KeysAt = { tab: "Everywhere", find: "" };

export function KeyboardKeys({
  groups,
  changes,
  at,
  onAt,
  onReset,
  onOpen,
  everywhere,
}: {
  groups: ShortcutGroup[];
  changes: KeyChanges;
  at: KeysAt;
  onAt: (at: KeysAt) => void;
  onReset: () => void;
  onOpen: () => void;
  /** What else is about the keys that work everywhere, over that tab's list. */
  everywhere: ReactNode;
}) {
  const { tab, find } = at;
  const isFinding = find.trim() !== "";
  const changed = (Object.keys(DEFAULT_KEYS) as ShortcutId[]).filter(
    (id) => changes.keys[id] !== DEFAULT_KEYS[id],
  ).length;
  const tabs = groups.map((g) => g.title);
  const pick = (next: Tab) => onAt({ tab: next, find: "" });
  const shown = groups.find((g) => g.title === tab);
  return (
    <>
      <div className="kd-key-bar">
        <input
          type="search"
          className="kd-key-find"
          aria-label="Find a shortcut"
          placeholder="Find a shortcut in every tab"
          value={find}
          onChange={(e) => onAt({ tab, find: e.target.value })}
          onKeyDown={(e) => {
            if (stepTabs(e, tabs, tab, pick) || e.key !== "Escape") return;
            e.preventDefault();
            e.stopPropagation();
            if (find) pick(tab);
            else e.currentTarget.blur();
          }}
        />
        {changed > 0 && <span className="kd-key-why">{changed} changed</span>}
        <AllKeys onReset={onReset} onOpen={onOpen} />
      </div>
      <div className="kd-key-bar">
        <RadioGroup
          className="kd-segmented"
          aria-label="Where the keys work"
          // What a search finds comes from every tab, so none is picked.
          value={isFinding ? "" : tab}
          onValueChange={(v) => pick(tabs.find((t) => t === v) ?? tab)}
        >
          {tabs.map((t) => (
            // biome-ignore lint/a11y/noLabelWithoutControl: ui-sdk's Radio renders the control this label names.
            <label key={t} className="kd-segment">
              <Radio value={t} className="kd-sr-only" />
              {t}
            </label>
          ))}
        </RadioGroup>
        <Kbd keys="⇥" />
      </div>
      {isFinding ? (
        <KeyGroups
          groups={findShortcuts(groups, find)}
          changes={changes}
          none={`No shortcut matches “${find.trim()}”.`}
        />
      ) : (
        <>
          {tab === "Everywhere" && everywhere}
          <p className="kd-settings-note">Press a key's box to change it. A key without a box is fixed.</p>
          {shown && (
            <Rows title={tab} rows={shown.rows.slice(0, shown.sub?.from)} changes={changes} at={at} onAt={onAt} />
          )}
          {shown?.sub && (
            <div className="kd-settings-group">
              <h2 className="kd-settings-caps">{shown.sub.title}</h2>
              <Rows
                title={shown.sub.title}
                rows={shown.rows.slice(shown.sub.from)}
                changes={changes}
                at={at}
                onAt={onAt}
              />
            </div>
          )}
        </>
      )}
    </>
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

/** What a search found, each tab's under its name. */
export function KeyGroups({ groups, changes, none }: { groups: ShortcutGroup[]; changes: KeyChanges; none?: string }) {
  if (groups.length === 0) return none && <p className="kd-settings-note">{none}</p>;
  return groups
    .flatMap(({ title, rows, sub }) => [
      { title: title as string, rows: rows.slice(0, sub?.from) },
      ...(sub ? [{ title: `${title}, ${sub.title}`, rows: rows.slice(sub.from) }] : []),
    ])
    .filter((g) => g.rows.length > 0)
    .map((g) => (
      <div key={g.title} className="kd-settings-group">
        <h2 className="kd-settings-caps">{g.title}</h2>
        <Rows title={g.title} rows={g.rows} changes={changes} />
      </div>
    ));
}

function Rows(props: {
  title: string;
  rows: Shortcut[];
  changes: KeyChanges;
  at?: KeysAt;
  onAt?: (at: KeysAt) => void;
}) {
  const { title, rows, changes, at, onAt } = props;
  // The place itself, so going to the same row again goes there again.
  const goal = (name: string) => (at?.row !== undefined && systemText(at.row, changes.mac) === name ? at : undefined);
  // Once you leave the row, nothing brings you back to it.
  const onLeft = () => at && onAt?.({ tab: at.tab, find: at.find });
  return (
    <ul className="kd-key-rows" aria-label={title}>
      {rows.map((r) =>
        "id" in r ? (
          <ChangeableRow
            key={`${r.id} ${r.name}`}
            id={r.id}
            name={r.name}
            changes={changes}
            goal={goal(r.name)}
            onLeft={onLeft}
          />
        ) : (
          <FixedRow key={`${r.keys} ${r.name}`} {...r} goal={goal(r.name)} onLeft={onLeft} />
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
  goal: KeysAt | undefined;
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
  goal: KeysAt | undefined;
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
