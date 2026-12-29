// Who has an issue on GitHub, and its milestone (boards WH-people and WH-milestone): each fact is a button that
// opens a menu, and what you pick shows on the sheet of `useChangeSheet` before it is sent.

import {
  loginsOf,
  type SprintChoice,
  type Unsent,
  type WorkItemDetails,
  type WorkItemPerson,
} from "@moonvane/azure-devops/protocol";
import { Menu, MenuCheckboxItem, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { type KeyboardEvent, type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { ShortcutId } from "../../../shared/default-keys.js";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { useKeys } from "../../bound-keys.js";
import { errorText } from "../../error-text.js";
import { sprintOf } from "../groups.js";
import type { Asking } from "./Move.js";
import { nameAmong, namesOf, Person, peopleWith } from "./people.js";

/** GitHub takes no more people on an issue. */
const MOST = 10;

type Listed<T> = T[] | { error: string } | null;

type GiveProps = {
  item: WorkItemDetails;
  items: Pick<ItemsBridge, "sprints" | "teammates">;
  /** Your changes to it that wait to go out, which the next one comes after. */
  waiting: readonly Unsent[];
  button: RefObject<HTMLButtonElement | null>;
  /** Something else than it has was picked: `useChangeSheet` asks before it is sent. */
  onPick: (asking: Asking) => void;
};

/** What the fact is once your changes that wait are out; `now` when none sets it, or they are held. */
function valueAfter(waiting: readonly Unsent[], what: "assigned" | "sprint", now: string): string {
  const held = waiting[0]?.held;
  if (held && held.why !== "going") return now;
  const set = waiting.flatMap(({ approved }) =>
    "change" in approved && approved.change.what === what ? [approved.change.to] : [],
  );
  return set.at(-1) ?? now;
}

/** What can be picked, asked for each time the menu opens. */
function useListed<T>(open: boolean, read: () => Promise<T[]>): Listed<T> {
  const [listed, setListed] = useState<Listed<T>>(null);
  const reading = useRef(read);
  reading.current = read;
  useEffect(() => {
    if (!open) return;
    let here = true;
    const show = (found: Listed<T>) => here && setListed(found);
    setListed(null);
    reading.current().then(show, (err: unknown) => show({ error: errorText(err) }));
    return () => {
      here = false;
    };
  }, [open]);
  return listed;
}

/** The fact as a button, and its menu. */
function FactMenu(props: {
  title: string;
  says: string;
  shortcut: ShortcutId;
  button: GiveProps["button"];
  open: boolean;
  onOpen: (open: boolean) => void;
  /** Whether what it lists is read. */
  ready: boolean;
  onKeyDown: (e: KeyboardEvent) => void;
  children: ReactNode;
}) {
  const { title, says, button, open, ready } = props;
  const chips = useKeys();
  // It opens before there is anything in it to take the focus.
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (open && ready) menu.current?.focus();
  }, [open, ready]);
  return (
    <Menu open={open} onOpenChange={props.onOpen}>
      <MenuTrigger
        ref={button}
        className="kd-button kd-item-give"
        data-variant="secondary"
        aria-label={`${title}: ${says}`}
      >
        <span>{says}</span>
        <Kbd keys={chips(props.shortcut)} />
      </MenuTrigger>
      <MenuContent
        className="kd-ctx kd-item-gives"
        aria-label={title}
        align="end"
        sideOffset={4}
        ref={menu}
        // Before the item with the focus has it, which takes ↵ too.
        onKeyDownCapture={(e) => {
          if (!e.metaKey && !e.ctrlKey && !e.altKey) props.onKeyDown(e);
        }}
      >
        <div className="kd-ctx-title" aria-hidden="true">
          {title}
        </div>
        {props.children}
      </MenuContent>
    </Menu>
  );
}

const Note = ({ error, reading }: { error?: string | undefined; reading: string }) => (
  <p className="kd-move-note" role={error === undefined ? "status" : "alert"}>
    {error ?? reading}
  </p>
);

/** Those who have it, then the others who can, you first in each. */
function choicesOf(has: readonly WorkItemPerson[], team: readonly WorkItemPerson[]): WorkItemPerson[] {
  const others = team.filter(({ id }) => !has.some((one) => one.id === id));
  return [...has, ...others.filter((one) => one.you), ...others.filter((one) => !one.you)];
}

/** Several people can have an issue, so they are ticked, and the change is reviewed once. */
function PeopleMenu({ item, items, waiting, button, onPick }: GiveProps) {
  const has = item.people ?? [];
  const [open, setOpen] = useState(false);
  // Only what you ticked or unticked, so someone who is given it by others meanwhile keeps it.
  const [turned, setTurned] = useState<ReadonlyMap<string | undefined, boolean>>(new Map());
  const team = useListed<WorkItemPerson>(open, () => items.teammates(item));
  const failed = team !== null && "error" in team ? `Couldn't read who can have it. ${team.error}` : undefined;
  const listed = Array.isArray(team) ? team : [];
  const from = valueAfter(waiting, "assigned", loginsOf(has));
  const having = peopleWith(from, [...has, ...listed]);
  const choices = choicesOf(having, [...listed, ...has]);
  const isOn = ({ id }: WorkItemPerson) => turned.get(id) ?? having.some((one) => one.id === id);
  const ticked = choices.filter(isOn);
  const to = loginsOf(ticked);
  const review = () => {
    setOpen(false);
    if (from === to) return;
    // In the order the menu has them, which is the order they are read in.
    const name = namesOf(ticked, "nobody", choices);
    onPick({ item, to: { what: "assigned", from, to, name, finishes: false, among: choices } });
  };
  return (
    <FactMenu
      title="Who has it"
      says={namesOf(has, "Nobody")}
      shortcut="devops.people"
      {...{ button, open }}
      onOpen={(next) => {
        setOpen(next);
        if (next) setTurned(new Map());
      }}
      ready={team !== null}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        // Space ticks the one the focus is on, and ↵ is for all of them.
        e.preventDefault();
        e.stopPropagation();
        review();
      }}
    >
      {choices.map((person) => (
        <MenuCheckboxItem
          key={person.id}
          className="kd-ctx-item"
          value={person.id ?? person.name}
          label={nameAmong(person, choices)}
          checked={isOn(person)}
          disabled={!isOn(person) && ticked.length >= MOST}
          onCheckedChange={(on) => setTurned(new Map(turned).set(person.id, on))}
        >
          <span className="kd-item-choice">
            <Person person={person} />
            {nameAmong(person, choices)}
          </span>
          {isOn(person) && <span aria-hidden="true">✓</span>}
        </MenuCheckboxItem>
      ))}
      {!Array.isArray(team) && <Note error={failed} reading="Reading who can have it…" />}
      {ticked.length >= MOST && <p className="kd-move-note">GitHub takes {MOST} people at most.</p>}
      <MenuSeparator className="kd-ctx-rule" />
      <MenuItem
        className="kd-ctx-item"
        value="review"
        label="Review the change"
        disabled={from === to}
        onSelect={review}
      >
        Review the change…
        <Kbd keys="↵" />
      </MenuItem>
    </FactMenu>
  );
}

function MilestoneMenu({ item, items, waiting, button, onPick }: GiveProps) {
  const [open, setOpen] = useState(false);
  const listed = useListed<SprintChoice>(open, () => items.sprints(item));
  const milestones = Array.isArray(listed) ? listed : [];
  const failed = listed !== null && "error" in listed ? `Couldn't read the milestones. ${listed.error}` : undefined;
  const from = valueAfter(waiting, "sprint", item.sprint);
  const pick = (name: string, to: string) => {
    setOpen(false);
    if (to !== from) onPick({ item, to: { what: "sprint", from, to, name, finishes: false } });
  };
  // One in none has its repository's name alone.
  const none = () => pick("no milestone", item.project);
  return (
    <FactMenu
      title="Milestone"
      says={sprintOf(item) ?? "Not in one"}
      shortcut="devops.milestone"
      {...{ button, open }}
      onOpen={setOpen}
      ready={listed !== null}
      onKeyDown={(e) => {
        const to = /^[1-9]$/.test(e.key) ? milestones[Number(e.key) - 1] : undefined;
        if (!to) return;
        e.preventDefault();
        e.stopPropagation();
        pick(to.name, to.path);
      }}
    >
      {milestones.map(({ name, path }, i) => (
        <MenuItem
          key={path}
          className="kd-ctx-item"
          value={path}
          label={name}
          aria-current={path === from || undefined}
          onSelect={() => pick(name, path)}
        >
          <span className="kd-move-to">
            {name}
            {path === from ? <span aria-hidden="true">✓</span> : "…"}
          </span>
          {i < 9 && <Kbd keys={String(i + 1)} />}
        </MenuItem>
      ))}
      {!Array.isArray(listed) && <Note error={failed} reading="Reading the milestones…" />}
      {Array.isArray(listed) && milestones.length === 0 && (
        <p className="kd-move-note">Its repository has no open milestones.</p>
      )}
      {sprintOf({ sprint: from }) !== null && listed !== null && (
        <>
          <MenuSeparator className="kd-ctx-rule" />
          <MenuItem className="kd-ctx-item" value="none" label="No milestone" onSelect={none}>
            No milestone…
          </MenuItem>
        </>
      )}
    </FactMenu>
  );
}

/** The buttons that change a fact of an issue, for those you may change. */
export type Gives = { [fact in NonNullable<WorkItemDetails["gives"]>[number]]?: ReactNode };

/** The buttons for the page's Details, and what their keys do. */
export function useGives(props: {
  item: WorkItemDetails | null;
  items: GiveProps["items"];
  waiting: GiveProps["waiting"];
  /** Asks about what was picked, and gives the focus back to that button. */
  askFrom: (button: GiveProps["button"]) => GiveProps["onPick"];
  /** Details has to show, which a narrow window folds. */
  onUnfold: () => void;
}): { gives: Gives; acts: Partial<Record<ShortcutId, () => void>> } {
  const { item, items, waiting, askFrom, onUnfold } = props;
  const people = useRef<HTMLButtonElement>(null);
  const milestone = useRef<HTMLButtonElement>(null);
  if (!item?.gives) return { gives: {}, acts: {} };
  const open = ({ current }: GiveProps["button"]) => {
    if (current?.offsetParent === null) flushSync(onUnfold);
    current?.scrollIntoView?.({ block: "nearest" });
    current?.click();
  };
  const [assigned, sprint] = [item.gives.includes("assigned"), item.gives.includes("sprint")];
  return {
    gives: {
      ...(assigned && {
        assigned: <PeopleMenu {...{ item, items, waiting }} button={people} onPick={askFrom(people)} />,
      }),
      ...(sprint && {
        sprint: <MilestoneMenu {...{ item, items, waiting }} button={milestone} onPick={askFrom(milestone)} />,
      }),
    },
    acts: {
      ...(assigned && { "devops.people": () => open(people) }),
      ...(sprint && { "devops.milestone": () => open(milestone) }),
    },
  };
}
