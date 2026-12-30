// Editing an item's title and texts (plan DO13, decision 0059): the field you write in. Only its sheet's Send sends it.

import { type Edit, keptText, type RichText, type WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { type KeyboardEvent, type ReactNode, type RefObject, useContext, useEffect, useMemo, useRef } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { useKeys } from "../../bound-keys.js";
import { isMac, modKey } from "../../keys.js";
import { type FieldProps, MarkdownField, useMarkdownSwitch } from "../../markdown/Field.js";
import { ReadPicture } from "../../parts/Picture.js";
import { sendKey } from "../../parts/SendFrame.js";
import { hostOf, onGitHub, there } from "../host.js";
import { fromEdit, markedOf, richOf, toEdit } from "./editable.js";
import { useChangeSheet } from "./Move.js";
import "./edit.css";

export type Part = Edit["what"];

/**
 * What you are writing in an item, and the item as it was when you began. `asked`: you have asked to save just this, and
 * the text was another by then. `also`: other texts whose links and names yours has, besides those of the item's.
 */
export type Editing = {
  what: Part;
  item: WorkItemDetails;
  typed: string;
  asked?: true;
  also?: readonly (RichText | null)[];
};

type OnEditing = (change: (was: Editing | undefined) => Editing | undefined) => void;

/** Editing the item that shows. */
export type Edits = {
  editing: Editing | undefined;
  onEditing: OnEditing;
  /** The item as it was last read. */
  now: WorkItemDetails;
  /** The text has changed in Azure DevOps since you began, and what you asked to save is another. */
  conflict: boolean;
  /** Opens the sheet, which sends; not `canSave` when there is nothing new to send. */
  save: () => void;
  canSave: boolean;
  sheet: ReactNode;
  /** What I goes to: the button that starts an edit, or the field while you write. */
  at: RefObject<HTMLElement | null>;
};

export const CALLED: Record<Part, string> = {
  title: "title",
  description: "description",
  criteria: "acceptance criteria",
};

/** Whether the item can have a description: a bug in Azure DevOps has its steps in its place. */
export const canDescribe = (item: WorkItemDetails) =>
  onGitHub(item) || item.description !== null || (item.steps === null && item.type !== "Bug");

/** What I edits: the first of the item's texts, or its title when it has none to edit. */
export function firstPart(item: WorkItemDetails): Part {
  if (canDescribe(item)) return "description";
  return item.criteria ? "criteria" : "title";
}

const readOf = (what: Part, item: WorkItemDetails) => (what === "title" ? { typed: item.title } : toEdit(item[what]));

/** A title or text as you edit it; null for one with something in it that would be lost. */
export function typedOf(what: Part, item: WorkItemDetails): string | null {
  const read = readOf(what, item);
  return "typed" in read ? read.typed : null;
}

/** Starts an edit, in Azure DevOps for a text with something in it that would be lost here. */
export function EditButton({ what, keyed, edits }: { what: Part; keyed: boolean; edits: Edits }) {
  const { now: item, onEditing, at } = edits;
  const chip = useKeys()("devops.edit");
  const read = readOf(what, item);
  const ref = (el: HTMLElement | null) => {
    if (keyed) at.current = el;
  };
  if ("lost" in read)
    return (
      <>
        <a
          ref={ref}
          className="kd-button"
          data-variant="quiet"
          href={item.url}
          target="_blank"
          rel="noreferrer noopener"
        >
          Edit {there(item)} ↗{keyed && <Kbd keys={chip} />}
        </a>
        <p className="kd-item-note">It has {read.lost}, which can’t be edited here.</p>
      </>
    );
  return (
    <Button
      ref={ref}
      variant="quiet"
      {...(keyed && { kbd: chip })}
      onClick={() => onEditing(() => ({ what, item, typed: read.typed }))}
    >
      {what === "title" || item[what] ? "Edit" : "Write"} <span className="kd-sr-only">the {CALLED[what]}</span>
    </Button>
  );
}

/**
 * What is sent of what you wrote; null when that is nothing new, so an unchanged text is never written anew. `began`: the
 * item as you began, which says what the links and names in yours are.
 */
function changeOf({ what, item, typed, also = [] }: Editing, began = item) {
  const name = CALLED[what];
  if (what === "title") {
    const to = typed.trim();
    return to === "" || to === item.title ? null : { what, name, from: item.title, to, markdown: false };
  }
  const was: RichText | null = item[what];
  const format = was?.format ?? (onGitHub(item) ? "markdown" : "html");
  const to = fromEdit(typed, format, [...also, began[what]]);
  if (typedOf(what, { ...item, [what]: to === "" ? null : richOf(format, to) }) === typedOf(what, item)) return null;
  return { what, name, from: textOf(what, item), to, markdown: format === "markdown" };
}

const textOf = (what: Part, item: WorkItemDetails) => (what === "title" ? item.title : keptText(item[what]));

/**
 * What you wrote as it stands to the item as it is now. Something else in it may have changed since you began, which is
 * nothing to this text. One you haven't touched follows the one in Azure DevOps, and is let go when that can't be edited
 * here.
 */
function standingOf(
  began: Editing,
  now: WorkItemDetails,
): { editing?: Editing; to?: ReturnType<typeof changeOf>; changed?: boolean } {
  const { what, item } = began;
  const theirs = typedOf(what, now);
  // Azure DevOps may write the same text in another way.
  const same = textOf(what, now) === textOf(what, item) || (theirs !== null && theirs === typedOf(what, item));
  if (!same && changeOf(began) === null)
    return theirs === null ? {} : { editing: { what, item: now, typed: theirs }, to: null };
  const editing = same ? { ...began, item: now } : began;
  return { editing, to: changeOf({ ...began, item: now }, editing.item), changed: !same };
}

/** The edit of `item`, which the window keeps in `editing` while another view shows, and its sheet. */
export function useEdits(props: {
  editing: Editing | undefined;
  onEditing: OnEditing;
  /** Null until it is read. */
  item: WorkItemDetails | null;
  items: Pick<ItemsBridge, "move" | "edit" | "people" | "linkables">;
  /** The item has changed, or is not as it shows. */
  onChanged: () => void;
  /** Why it wasn't saved, or may not have been, when its sheet was gone by then. */
  onLate: (why: string) => void;
}): Edits | undefined {
  const { editing: began, onEditing, item, items, onChanged, onLate } = props;
  const at = useRef<HTMLElement>(null);
  // What you have written since, here or in another of its texts, is another edit.
  const isSent = (was: Editing | undefined) => was?.what === began?.what && was?.typed === began?.typed;
  const { ask, sheet } = useChangeSheet({
    ...{ items, onChanged, onLate },
    onSent: () => onEditing((was) => (isSent(was) ? undefined : was)),
    onSince: () => onEditing((was) => (was && isSent(was) ? { ...was, asked: true } : was)),
    onClosed: () => at.current?.focus(),
  });
  if (!item) return undefined;
  const { editing, to = null, changed = false } = began ? standingOf(began, item) : {};
  const conflict = changed && to !== null && editing?.asked === true;
  const save = () => {
    // Both show first, since it may have changed under your hands. Before that nothing takes the field from you.
    if (changed && !conflict) onEditing((was) => was && { ...was, asked: true });
    else if (to) ask({ item, to });
  };
  return { ...{ editing, onEditing, now: item, conflict, save, canSave: to !== null, sheet, at } };
}

function TitleField({ value, onChange, label, field }: Pick<FieldProps, "value" | "onChange" | "label" | "field">) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const { current } = ref;
    field.current = current;
    current?.focus();
    current?.setSelectionRange(current.value.length, current.value.length);
  }, [field]);
  return (
    <input
      ref={ref}
      type="text"
      maxLength={255}
      className="kd-edit-field"
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

/** The field you write in, in the text's place (boards item-edit and ME-*). */
export function Editor({ editing, edits }: { editing: Editing; edits: Edits }) {
  const { onEditing, at, save, canSave } = edits;
  const { what, item, typed, asked, also } = editing;
  const { asMarkdown, markdownSwitch, onKey } = useMarkdownSwitch();
  const picture = useContext(ReadPicture) ?? undefined;
  const was = what === "title" ? null : item[what];
  const signs = useMemo(() => ({ marked: markedOf([...(also ?? []), was]) }), [also, was]);
  const cancel = () => onEditing(() => undefined);
  const onKeyDown = (e: KeyboardEvent) => {
    // Esc and ↵ belong to an input method's suggestions while they show.
    if (e.nativeEvent.isComposing) return;
    // One the text used is nobody else's, such as ⌘B, which hides the sidebar's files elsewhere.
    if (e.defaultPrevented) return e.stopPropagation();
    if (e.key === "Escape") cancel();
    else if (sendKey(e) && !e.repeat) save();
    else if (what === "title" || !onKey(e.nativeEvent)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const field = {
    value: typed,
    onChange: (next: string) => onEditing(() => ({ what, item, typed: next, ...(also && { also }) })),
    label: `The ${CALLED[what]} of #${item.id}`,
    field: at,
  };
  const format = what === "title" ? null : (was?.format ?? (onGitHub(item) ? "markdown" : "html"));
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Esc and ⌘↵ act from Save and Cancel as well as the field.
    <div className="kd-edit" onKeyDown={onKeyDown}>
      {format === null ? (
        <TitleField {...field} />
      ) : (
        <MarkdownField {...{ ...field, picture, asMarkdown, signs }} lines={format === "html"} />
      )}
      <div className="kd-edit-actions">
        <Button variant="primary" kbd={modKey(isMac(), "↵")} disabled={!canSave} onClick={save}>
          Save to #{item.id}
        </Button>
        <Button variant="secondary" kbd="Esc" onClick={cancel}>
          Cancel
        </Button>
        {asked ? (
          <p className="kd-item-note" role="alert">
            The {CALLED[what]} changed {there(item)}, so nothing was sent.
          </p>
        ) : (
          <p className="kd-item-note">
            Everyone on the item sees it. {hostOf(item)} keeps the old text in its history.
          </p>
        )}
        {format !== null && markdownSwitch}
      </div>
    </div>
  );
}
