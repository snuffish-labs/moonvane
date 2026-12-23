// Editing an item's title and texts (plan DO13, decision 0059): the field you write in. Only its sheet's Send sends it.

import type { Edit, RichText, WorkItemDetails } from "@moonvane/azure-devops/protocol";
import { type KeyboardEvent, type RefObject, useEffect, useRef } from "react";
import type { ItemsBridge } from "../../../shared/ipc.js";
import { Button } from "../../../ui/components/Button.js";
import { Kbd } from "../../../ui/components/Kbd.js";
import { isMac, modKey } from "../../keys.js";
import { fromEdit, toEdit } from "./editable.js";
import { useChangeSheet } from "./Move.js";
import { sendKey } from "./SendFrame.js";
import "./edit.css";

export type Part = Edit["what"];

/** What you are writing in an item, and the item as it was when you began. */
export type Editing = { what: Part; item: WorkItemDetails; typed: string };

/** Editing the item that shows. The window keeps what you write while another view shows. */
export type Edits = {
  editing: Editing | undefined;
  onEditing: (change: (was: Editing | undefined) => Editing | undefined) => void;
  /** The item as it was last read. */
  now: WorkItemDetails;
  items: Pick<ItemsBridge, "move" | "edit">;
  /** The item has changed, or is not as it shows. */
  onChanged: () => void;
  /** Why it wasn't saved, or may not have been, when its sheet was gone by then. */
  onLate: (why: string) => void;
  /** What I goes to: the button that starts an edit, or the field while you write. */
  at: RefObject<HTMLElement | null>;
};

const CALLED: Record<Part, string> = {
  title: "title",
  description: "description",
  criteria: "acceptance criteria",
};

/** Whether the item can have a description: a bug has its steps in its place. */
export const canDescribe = ({ description, steps, type }: WorkItemDetails) =>
  description !== null || (steps === null && type !== "Bug");

/** What I edits: the first of the item's texts, or its title when it has none to edit. */
export function firstPart(item: WorkItemDetails): Part {
  if (canDescribe(item)) return "description";
  return item.criteria ? "criteria" : "title";
}

const typedOf = (what: Part, item: WorkItemDetails) => (what === "title" ? item.title : toEdit(item[what]));

/** Starts an edit, in Azure DevOps for a text with something in it that would be lost here. */
export function EditButton(props: Edits & { what: Part; item: WorkItemDetails; keyed: boolean }) {
  const { what, item, keyed, onEditing, at } = props;
  const typed = typedOf(what, item);
  const ref = (el: HTMLElement | null) => {
    if (keyed) at.current = el;
  };
  if (typed === null)
    return (
      <a
        ref={ref}
        className="kd-button"
        data-variant="quiet"
        href={item.url}
        target="_blank"
        rel="noreferrer noopener"
        title={`The ${CALLED[what]} has something in it that can't be edited here, such as a table or a picture`}
      >
        Edit in Azure DevOps ↗{keyed && <Kbd keys="I" />}
      </a>
    );
  return (
    <Button
      ref={ref}
      variant="quiet"
      {...(keyed && { kbd: "I" })}
      onClick={() => onEditing(() => ({ what, item, typed }))}
    >
      {what === "title" || item[what] ? "Edit" : "Write"} <span className="kd-sr-only">the {CALLED[what]}</span>
    </Button>
  );
}

/** What is sent of what you wrote; null when that is nothing new, so an unchanged text is never written anew. */
function changeOf({ what, item, typed }: Editing) {
  const name = CALLED[what];
  if (what === "title") {
    const to = typed.trim();
    return to === "" || to === item.title ? null : { what, name, from: item.title, to, markdown: false };
  }
  const was: RichText | null = item[what];
  const format = was?.format ?? "html";
  const to = fromEdit(typed, format);
  if (toEdit({ format, text: to }) === toEdit(was)) return null;
  return { what, name, from: was?.text ?? "", to, markdown: format === "markdown" };
}

const textOf = (what: Part, item: WorkItemDetails) => (what === "title" ? item.title : (item[what]?.text ?? ""));

/** The field you write in, in the text's place (board item-edit). */
export function Editor(props: Edits & { editing: Editing }) {
  const { editing, onEditing, now, items, onChanged, onLate, at } = props;
  const { what, typed } = editing;
  // Something else in the item may have changed since you began, which is nothing to this text.
  const item = textOf(what, now) === textOf(what, editing.item) ? now : editing.item;
  const field = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const { ask, sheet } = useChangeSheet({
    ...{ items, onChanged, onLate },
    // What you have written since, here or in another of its texts, isn't sent.
    onSent: () => onEditing((was) => (was?.what === what && was.typed === typed ? undefined : was)),
    onClosed: () => field.current?.focus(),
  });
  useEffect(() => {
    const { current } = field;
    at.current = current;
    current?.focus();
    current?.setSelectionRange(current.value.length, current.value.length);
  }, [at]);
  const to = changeOf(editing);
  const save = () => to && ask({ item, to });
  const cancel = () => onEditing(() => undefined);
  const onKeyDown = (e: KeyboardEvent) => {
    // Esc and ↵ belong to an input method's suggestions while they show.
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") cancel();
    else if (sendKey(e) && !e.repeat) save();
    else return;
    e.preventDefault();
  };
  const shared = {
    ref: field,
    className: "kd-edit-field",
    "aria-label": `The ${CALLED[what]} of #${item.id}`,
    value: typed,
    onChange: (e: { target: { value: string } }) => onEditing(() => ({ ...editing, typed: e.target.value })),
    onKeyDown,
  };
  return (
    <div className="kd-edit">
      {what === "title" ? <input type="text" maxLength={255} {...shared} /> : <textarea rows={5} {...shared} />}
      <div className="kd-edit-actions">
        <Button variant="primary" kbd={modKey(isMac(), "↵")} disabled={!to} onClick={save}>
          Save to #{item.id}
        </Button>
        <Button variant="secondary" kbd="Esc" onClick={cancel}>
          Cancel
        </Button>
        <p className="kd-item-note">Everyone on the item sees it. Azure DevOps keeps the old text in its history.</p>
      </div>
      {sheet}
    </div>
  );
}
