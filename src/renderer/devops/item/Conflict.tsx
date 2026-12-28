// What you wrote in an item's text that has changed in Azure DevOps since you began (plan DO13, board item-conflict).

import { Button } from "../../../ui/components/Button.js";
import { StatusRing } from "../../../ui/components/StatusRing.js";
import { useKeys } from "../../bound-keys.js";
import { there } from "../host.js";
import { bothOf, type Part, versionsOf } from "./both.js";
import { CALLED, type Edits, typedOf } from "./Edit.js";
import { isAmbiguous } from "./editable.js";
import { wordsOf } from "./RichText.js";

function Version({ title, parts }: { title: string; parts: Part[] }) {
  return (
    <div className="kd-conflict-version">
      <h4 className="kd-item-caps">{title}</h4>
      <p>
        {parts.map(({ text, differs }, i) =>
          // biome-ignore lint/suspicious/noArrayIndexKey: a part's place in its text is its identity.
          differs ? <strong key={i}>{text}</strong> : <span key={i}>{text}</span>,
        )}
      </p>
    </div>
  );
}

/** Both texts where they differ, and the three ways on. Nothing is sent from here but by the sheet. */
export function Conflict({ edits }: { edits: Edits }) {
  const { editing, onEditing, now, at, save } = edits;
  const chip = useKeys()("devops.edit");
  if (!editing) return null;
  const { what, item, typed, also = [] } = editing;
  const theirs = typedOf(what, now);
  // One that can't be edited here still shows by its words.
  const text = what === "title" ? null : now[what];
  const versions = versionsOf(typed, theirs ?? (text ? wordsOf(text) : ""));
  const mine = what === "title" ? [] : [...also, item[what]];
  const canJoin = theirs !== null && !isAmbiguous([...mine, text]);
  const both = () => {
    if (canJoin)
      onEditing(() => ({ what, item: now, typed: bothOf(typedOf(what, item) ?? "", typed, theirs), also: mine }));
  };
  return (
    <section className="kd-conflict" aria-label="It changed while you wrote">
      <p className="kd-conflict-head" role="alert">
        <StatusRing state="error" size={14} />
        <b>
          The {CALLED[what]} changed {there(item)} while you wrote
        </b>
      </p>
      <div className="kd-conflict-versions">
        <Version title="Yours, not saved" parts={versions.mine} />
        <Version title={`Theirs, ${there(item)}`} parts={versions.theirs} />
      </div>
      <div className="kd-edit-actions">
        <Button variant="primary" kbd="↵" onClick={() => onEditing(() => undefined)}>
          Keep theirs
        </Button>
        {canJoin && (
          <Button
            ref={(el) => {
              at.current = el;
            }}
            variant="secondary"
            kbd={chip}
            onClick={both}
          >
            Edit both together
          </Button>
        )}
        <Button variant="secondary" onClick={save}>
          Save mine over it…
        </Button>
      </div>
    </section>
  );
}
